/**
 * A Windows machine as a host (plan 2.1.3-beta.30, section 5 and steps L7.3,
 * L7.4 and L7.8): the Windows legs' own live
 * file, short and of their own (plan C9), not the POSIX device check forced
 * through Windows.
 *
 * Where it runs: the dispatch-only `remote-helper-e2e-windows` job of
 * ci.yml, after tests/live/windows-host-setup.ps1 and
 * tests/live/windows-host-accounts.mjs, against the runner's own sshd on
 * 127.0.0.1 (the job's windows-x64 entry on windows-2025, its windows-arm64
 * entry on windows-11-arm). It is not part of any other suite
 * (vitest.config.ts does not include tests/live), and it fails, never skips,
 * when what it needs is not given:
 *   npx vitest run --config vitest.live.config.ts tests/live/remote-windows-host.live.ts --retry=0
 *
 * What it takes, from the environment (no secret anywhere: it signs in by
 * key only, with the key files the set-up made):
 *   REMOTE_HELPER_HOSTS   the set-up's hosts file (windows-hosts.json)
 *   REMOTE_HELPER_NEVER   hosts to refuse, beside the hosts file's "never" (./never-hosts.ts)
 *   REMOTE_HELPER_OUT     a folder for the readings (optional)
 *   REMOTE_HELPER_ROW, REMOTE_HELPER_ARCH, REMOTE_HELPER_TARGET
 *                         the Windows leg (tests/live/host-tools.ts windowsLegOf)
 *   REMOTE_HELPER_BIN     the leg's helper (aicc-helper.exe, the job's build);
 *                         the two console files are node-pty's for the leg's
 *                         architecture, and the manifest is written here by
 *                         the packaging's own writer
 *                         (scripts/write-helper-manifest.mjs), as the device
 *                         check writes its other build's
 *   REMOTE_HELPER_FAKE_CLI_DIR
 *                         the folder the job put the fake CLI in as claude.exe
 *                         (first on each throwaway account's own Path)
 *   REMOTE_WINDOWS_ROUND  `x64-node` (optional): step L7.8's second run on the
 *                         windows-arm64 leg, under x64 Node, one round of E1 and
 *                         E2 under cmd.exe, with readings of its own
 *
 * What it checks:
 *   1. The host is the leg's Windows system: each account the set-up gave a
 *      key signs in by key, and the host answers the leg's architecture.
 *   2. The Windows host tools answer there, in the plan's C1 wrapper.
 *   3. The leg's row is a Windows row that takes the host's answer.
 *   4. Step L7.4's rounds (and L7.8's on windows-arm64), through the app's
 *      own remote-helper code under Node, real ssh and the real helper, the
 *      machine's OpenSSH DefaultShell switched before each round (cmd.exe,
 *      Windows PowerShell, PowerShell 7 and Git Bash on windows-x64; cmd.exe
 *      and Windows PowerShell on windows-arm64), each round as the standard
 *      account: E1 Add and Check (the record names the round's shell, the
 *      three files there by their hashes); the post-connect wrapper of the
 *      round's shell run in that shell (E5), its variable carried, Ctrl-C
 *      while its program runs leaving the shell (the tab not ended), `exit 3`
 *      ending the tab with 3, and, under Git Bash, `cmd //c` and a `/x`
 *      value as Git Bash passes them (read, and compared with the app's
 *      reader); E6 a partner terminal in its folder; E2 a Claude Code tab on
 *      the fake CLI; E3 its link's ssh killed and the tab back; E4 an SSH
 *      Persistent tab let go as a quit lets it go, listed, and attached
 *      again by a new machine list over the same store, with its replay (the
 *      hold's 3); E12 that session's holder tree ended on the machine: the
 *      tab says it is over at its first try (the bridge's 3), the list names
 *      it no more; E7 Remove, the device folder gone and no process of it.
 *   5. On windows-x64 only, the accounts of fact F16 and the administrator,
 *      under cmd.exe: E1, E2 and E7 for each (plan C14, step L7.4).
 *
 * Lane L7 part 2b's fix round adds to each round (native Node only): E8, a
 * Claude Code tab on the fake CLI whose status line command and hook
 * command, run there through Git for Windows' bash as Claude Code on
 * Windows runs them, and whose tool server, started there as Claude Code
 * starts it, each reach this side once, as the tab's, and whose program
 * sees each name of plan C11's required set; E11, the scrollback reading,
 * the fake CLI's flood of 200 lines under the bundled console (OpenConsole
 * there) and under the system console as the control, each counted in a
 * terminal of this side with a scrollback; and a tab started in a project
 * folder, one under the profile and one under the drive root, with what
 * the host reads took from each (lane L8 part 1's hand-off: a project under
 * a drive root reads as `mode`). The process reads have their positive
 * controls: a command line that holds the round's word is found, and the
 * holder of a tab is found by its session while it runs.
 *
 * E9 (the restart check, a real Claude Code turn) and E10 (a saved
 * password) run in their own files on these legs: remote-restart.live.ts
 * and remote-password.live.ts.
 *
 * Lane L7 part 2f (the owner's rule of 6 Dec 2026: any legal Windows account
 * name and folder works end to end, Sean O'Brien's included), on windows-x64:
 * the apostrophe-name account ("aicc O'Brien") signs in, by an ssh config
 * file's User, since the ssh here refuses such a name on its command line,
 * and the app says why it cannot reach it, before ssh starts; the
 * apostrophe-profile account (its profile folder made as "aicc D'Arcy", the
 * account renamed after) runs E1, E2, E8 and E7 under cmd.exe, so the
 * helper's path, the session's files and its hook and status line commands
 * hold an apostrophe, run through Git Bash as Claude Code runs them.
 *
 * 2.1.3-beta.31 (plan section 5's L10 tests): each round but
 * the x64 Node one runs the spawn door's row after E1: a config made in the
 * New Session dialog, which names no Remote OS, read with the remote OS main
 * takes from the round's record, takes a drive path to a folder with a space
 * and an apostrophe and still refuses &; with no machine added it is refused
 * at its colon; the dialog reads the machine's card the same way. The plan
 * names it for windows-arm64, where no app check runs; it costs nothing on
 * windows-x64 too. Lane L10's fix round adds 4b, on both legs: Add from a
 * config made in that dialog, which names no Remote OS, as every package
 * asks it (first for a Linux machine or a Mac, the bundle here carrying a
 * Linux row whose file is not there, so nothing of it can be sent), asked
 * again for Windows and added, the door row on that record, then Remove.
 * Lane L18 (beta.31) makes its cmd.exe row pass (it was marked expected to
 * fail: the sh probe's ssh ended with 255 there, which Add read as no
 * connection), and each 4b row first reads what the sh probe's ssh gives
 * under its shell (the reading `<row>-sh-probe`, and a READING line in the
 * job's log). 2.1.3-beta.43: the probe's text goes on the input, so under
 * cmd.exe as under PowerShell nothing of it is run as a command: the one
 * program not found is /bin/sh itself and ssh ends with no 255. Beside it
 * each row reads the probe's time sent that way and sent with its text in
 * the command, as before (`<row>-sh-probe-times`).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn, spawnSync, type SpawnSyncReturns } from 'child_process'
import { createHash, randomBytes } from 'crypto'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { hostActions, readWindowsAnswer, windowsCommand, windowsLegOf, windowsTools } from './host-tools'
import { drawnFromLimits } from './drawn-limits'
import { askHookListen } from './hook-port'
import { readHostForStart, readLimitsCopyOnHost } from '../../src/main/remote-helper/host-reads'
import { accountFolder, accountSettingsMergeOf, accountSettingsReadOf, prepareAccountFolder, signOutOnMachine, userSettingsReadOf } from '../../src/main/remote-helper/host-accounts'
import { CODEX_REMOTE_ACCOUNTS, codexRemoteLaunch } from '../../src/main/providers/codex/remote-launch'
import type { RemoteLaunchPlan } from '../../src/main/remote-helper/session'
import type { HelperLimitsReport } from '../../src/shared/helper-limits'
import { _resetMachineLimitsForTest } from '../../src/main/remote-helper/machine-limits'
import { checkTarget } from './never-hosts'
import { RemoteMachines, WINDOWS_PROBE_CLIS, launchHash, scriptHostOf, type MachineStore, type RemoteMachineRecord } from '../../src/main/remote-helper/machines'
import { afterHashLine, newNonce, nodeSshRunner, openScriptStream, readScriptResult, runScript, sshEndUnexplained, sshFailure, type ExecResult } from '../../src/main/remote-helper/ssh-exec'
import { userNeedsFile } from '../../src/main/remote-helper/ssh-user-file'
import { readWindowsProbe } from '../../src/main/remote-helper/windows-probe'
import { holderLabel, scriptCommand, scriptText } from '../../src/main/remote-helper/scripts'
import { RemoteHelperPty, machineStepLaunchSpec, remoteHelperCommands, remoteSessionId, stepPtyId, tokenStartSpec, type TokenStart } from '../../src/main/remote-helper/session'
import { machineSystems, plainTerminalLaunchOf, remoteLaunchOf, setRemoteHelperDeps, type RemoteHelperDeps } from '../../src/main/remote-helper'
import { configFolderRefusal, machineSystemsOfCards, withResolvedRemoteOs } from '../../src/shared/remote-os'
import { remoteFolderRefusal, usualPathUserNameProblem } from '../../src/shared/remote-names'
import { claudeRemoteLaunch } from '../../src/main/providers/claude/remote-launch'
import { PLUGIN_SKILLS, PLUGIN_TREE, STAGED_SKILL_MARK, pluginFlatFiles } from '../../src/main/canvas/canvas-plugin-text'
import { accountSidOf, notPrivateFolders, pluginProofReads } from './plugin-proof'
import { HOST_HELPER_ROWS, type BundledHostHelper } from '../../src/main/remote-helper/manifest'
import { makeWindowsBundle } from './windows-bundle'
import { listKept } from '../../src/main/remote-helper/kept'
import { postConnectShell, routeSshTab, type Route } from '../../src/main/remote-helper/route'
import { windowsCommandOpensShell } from '../../src/shared/post-connect-shape'
import type { SSHOptions } from '../../src/main/ssh-options'
import type { RemoteSignalDeps } from '../../src/main/remote-helper'
import { HolderConnection } from '../../src/main/session-helper/connection'
import { readRecord, type LaunchSpec } from '../../src/main/session-helper/protocol'
import { Terminal } from '@xterm/headless'

const need = (name: string): string => {
  const v = process.env[name]
  if (!v) throw new Error(`${name} is not set: this check needs it (see the file's header)`)
  return v
}

/** The Windows leg of this run (tests/live/host-tools.ts). */
const LEG = windowsLegOf()
const TOOLS = windowsTools()
/** Step L7.8's second run on windows-arm64 (#530's last acceptance line):
 *  x64 Node, under emulation, as the app side, for one round of E1 and E2
 *  under cmd.exe (then E7, which leaves the machine as it was). */
const X64_NODE_ROUND = process.env.REMOTE_WINDOWS_ROUND === 'x64-node'

/** #519's scenarios on a Windows host (plan section 5), and the steps that add each here. */
const SCENARIOS: ReadonlyArray<{ readonly id: string; readonly what: string }> = [
  { id: 'E1', what: 'add and check the machine' },
  { id: 'E2', what: 'start a session' },
  { id: 'E3', what: 'a dropped connection comes back' },
  { id: 'E4', what: 'keep through a quit' },
  { id: 'E5', what: 'a post-connect command' },
  { id: 'E6', what: 'the partner terminal' },
  { id: 'E7', what: 'remove, and nothing is left' },
  { id: 'E8', what: 'parity with the fake CLI: a status line field, one hook event, one tool call, the environment names the program sees' },
  { id: 'E11', what: 'the scrollback reading under the bundled console, the system console as the control' },
  { id: 'E12', what: 'a session ended on the machine reads as gone' },
  { id: 'E13', what: 'a post-connect command runs from a file as typed, and the CLI starts with the environment it left (cmd.exe and Git Bash)' },
  { id: 'E14', what: "a container config's post-connect command runs on the machine as a one-shot step of its own, and its exit status is what the tab is told" },
]

/** The scenarios no test of this file runs yet, and why: none since lane L7
 *  part 2b's fix round (E9 and E10 have files of their own). */
const NOT_HERE: Readonly<Record<string, string>> = {}

const OUT = process.env.REMOTE_HELPER_OUT
/** Each scenario's rounds that passed, by scenario id. */
const passed: Record<string, string[]> = {}
const readings: Record<string, unknown> = {
  leg: { id: LEG.id, arch: LEG.arch, target: LEG.target, row: LEG.row ? LEG.row.id : null },
  scenarios: passed,
  notRunYet: SCENARIOS.filter((s) => NOT_HERE[s.id]).map((s) => `${s.id} ${s.what}: ${NOT_HERE[s.id]}`),
}
const note = (k: string, v: unknown) => { readings[k] = v }
const ran = (id: string, round: string) => { (passed[id] ??= []).push(round) }

/** The mutation run's faults (each new check shown red once, lane L7 part
 *  2b): `<fault>@<round>`, each a wrong behaviour of the product or the
 *  machine made here, in that round only. Empty in every run but the
 *  mutation run's own commit; the readings name the set. */
const MUTANTS: ReadonlySet<string> = new Set<string>([])
const mutant = (fault: string, round: string): boolean => MUTANTS.has(`${fault}@${round}`)
readings.mutants = [...MUTANTS]

interface Account { role: string; user: string; key: string; keyPlace: string | null }
interface HostsFile { host: string; port: number; ssh?: string | null; never?: unknown; accounts: Account[] }
let hosts: HostsFile

/** One tool over ssh, by key, in the C1 wrapper: what it printed and the
 *  closing step's status. No ssh config file is read (`-F none`): the
 *  scenarios write one for the app's own ssh (useKey), and this one names
 *  its key itself. */
function onHost(a: Account, body: readonly string[]): { status: number | null; ssh: number | null; out: Buffer; err: string } {
  const c = windowsCommand(body)
  const r = spawnSync(hosts.ssh || 'ssh', onHostArgs(a, c.command), { input: Buffer.alloc(0), timeout: 90_000, windowsHide: true })
  const err = Buffer.from(r.stderr ?? '')
  return { status: readWindowsAnswer(err, c.nonce).status, ssh: r.status, out: Buffer.from(r.stdout ?? ''), err: err.toString('utf8').slice(0, 600) }
}

function onHostArgs(a: Account, command: string): string[] {
  return ['-F', 'none', '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', 'PreferredAuthentications=publickey', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=20', '-i', a.key, '-p', String(hosts.port), '-l', a.user, '--', hosts.host, command]
}

/** Lane L7 part 2f: whether the ssh here refuses this account's name on its
 *  command line, by the app's own rule (ssh-user-file.ts userNeedsFile). */
const nameRefusedOnCommandLine = (a: Account): boolean => userNeedsFile(a.user, null)

/** Lane L7 part 2f: onHost for an account whose name the ssh here refuses on
 *  its command line (an apostrophe: valid_ruser): its name and key named by an
 *  ssh config file of the run's, which that check does not read. The key is
 *  the standard account's under the `wrong-key` mutation. */
function onHostByConfig(a: Account, body: readonly string[]): { status: number | null; ssh: number | null; out: Buffer; err: string } {
  if (/["\r\n]/.test(a.user)) throw new Error(`the user name cannot go in an ssh config: ${JSON.stringify(a.user)}`)
  const key = (mutant('wrong-key', a.role) ? account('standard').key : a.key).split('\\').join('/')
  if (/["\r\n]/.test(key)) throw new Error(`the key file's path cannot go in an ssh config: ${JSON.stringify(a.key)}`)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-l7f-'))
  const file = path.join(dir, 'config')
  fs.writeFileSync(file, `Host aicc-by-config\n  HostName ${hosts.host}\n  Port ${hosts.port}\n  User "${a.user}"\n  IdentityFile "${key}"\n  IdentitiesOnly yes\n`)
  try {
    const c = windowsCommand(body)
    const r = spawnSync(hosts.ssh || 'ssh', ['-F', file, '-o', 'BatchMode=yes', '-o', 'PreferredAuthentications=publickey', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=20', '--', 'aicc-by-config', c.command], { input: Buffer.alloc(0), timeout: 90_000, windowsHide: true })
    const err = Buffer.from(r.stderr ?? '')
    return { status: readWindowsAnswer(err, c.nonce).status, ssh: r.status, out: Buffer.from(r.stdout ?? ''), err: err.toString('utf8').slice(0, 600) }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

/** onHost without holding this process (lane L7 part 2b's second fix round,
 *  the recheck's BLOCKER 0): the app's side of each tab runs in this process,
 *  and a tool call through a holder is served by it while the exchange runs.
 *  onHost's spawnSync held this process's event loop for the whole exchange,
 *  so the call reached the app's side only after its relay had ended (E8's
 *  readings in every Windows round: no line, exit 0, nothing served). */
function onHostAsync(a: Account, body: readonly string[], ms = 90_000): Promise<{ status: number | null; ssh: number | null; out: Buffer; err: string }> {
  const c = windowsCommand(body)
  return new Promise((resolve) => {
    const child = spawn(hosts.ssh || 'ssh', onHostArgs(a, c.command), { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    const out: Buffer[] = []
    const err: Buffer[] = []
    child.stdout.on('data', (b: Buffer) => out.push(b))
    child.stderr.on('data', (b: Buffer) => err.push(b))
    child.stdin.end()
    const timer = setTimeout(() => child.kill(), ms)
    let done = false
    const end = (code: number | null, why = ''): void => {
      if (done) return
      done = true
      clearTimeout(timer)
      const e = Buffer.concat(err)
      resolve({ status: readWindowsAnswer(e, c.nonce).status, ssh: code, out: Buffer.concat(out), err: `${why}${e.toString('utf8')}`.slice(0, 600) })
    }
    child.on('error', (x) => end(null, `${x.message}\n`))
    child.on('close', (code) => end(code))
  })
}

const account = (role: string): Account => {
  const a = hosts.accounts.find((x) => x.role === role)
  if (!a) throw new Error(`the hosts file has no ${role} account`)
  return a
}

// ---------------------------------------------------------------- the rounds' machinery (step L7.4)

const SYSTEM_ROOT = process.env.SystemRoot ?? process.env.WINDIR ?? 'C:\\Windows'
const PROGRAM_FILES = process.env.ProgramFiles ?? 'C:\\Program Files'
type ShellId = 'cmd' | 'powershell' | 'pwsh' | 'git-bash'
/** Each ssh shell a round runs under: its OpenSSH DefaultShell (none: cmd.exe). */
const SHELLS: Readonly<Record<ShellId, { readonly name: string; readonly path: string | null }>> = {
  cmd: { name: 'cmd.exe', path: null },
  powershell: { name: 'Windows PowerShell', path: `${SYSTEM_ROOT}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe` },
  pwsh: { name: 'PowerShell 7', path: `${PROGRAM_FILES}\\PowerShell\\7\\pwsh.exe` },
  'git-bash': { name: 'Git Bash', path: `${PROGRAM_FILES}\\Git\\bin\\bash.exe` },
}
/** The rounds of this leg (plan section 5): every outer shell on
 *  windows-x64, cmd.exe and Windows PowerShell on windows-arm64. */
const ROUND_SHELLS: readonly ShellId[] = X64_NODE_ROUND ? ['cmd'] : LEG.id === 'windows-x64' ? ['cmd', 'powershell', 'pwsh', 'git-bash'] : ['cmd', 'powershell']
/** The accounts of fact F16 and the administrator: windows-x64 only (plan
 *  section 5); and lane L7 part 2f's apostrophe-profile account, whose round
 *  runs E8 too (its hook and status line commands, an apostrophe in them). */
const ROUND_ACCOUNTS: readonly string[] = !X64_NODE_ROUND && LEG.id === 'windows-x64' ? ['administrator', 'non-ascii-name', 'space-name', 'non-ascii-profile', 'apostrophe-profile'] : []
/** Lane L7 part 2f: the accounts that must sign in on the leg: the standard
 *  and administrator ones on each, and on windows-x64 the two apostrophe ones. */
const mustSignIn = (role: string): boolean => role === 'standard' || role === 'administrator' || (LEG.id === 'windows-x64' && (role === 'apostrophe-name' || role === 'apostrophe-profile'))

const REG = `${SYSTEM_ROOT}\\System32\\reg.exe`
const OPENSSH_KEY = 'HKLM\\SOFTWARE\\OpenSSH'
/** The image's own DefaultShell, put back after the rounds; null: none was set. */
let shellAsFound: string | null | undefined

/** The longest a reg.exe call is waited for (beta.36 lane HOSTKILL). It
 *  answers in well under a second; spawnSync holds this whole process while
 *  it runs, so one that never ended would hold the step with no limit. */
const REG_MS = 30_000

/** reg.exe with `args`, ended at REG_MS: a call that does not end in time,
 *  or does not start, fails here with what it was. */
function reg(args: readonly string[]): SpawnSyncReturns<string> {
  const r = spawnSync(REG, [...args], { encoding: 'utf8', windowsHide: true, timeout: REG_MS })
  if (r.error) {
    const timedOut = (r.error as NodeJS.ErrnoException).code === 'ETIMEDOUT'
    throw new Error(`reg.exe ${args.join(' ')} ${timedOut ? `did not end within ${REG_MS / 1000} s and was ended` : `did not start: ${r.error.message}`}`)
  }
  return r
}

function readDefaultShell(): string | null {
  const r = reg(['query', OPENSSH_KEY, '/v', 'DefaultShell'])
  if (r.status !== 0) return null
  const m = /DefaultShell\s+REG_\w+\s+(.+)$/m.exec(String(r.stdout))
  return m ? m[1].trim() : null
}

/** Sets the machine's OpenSSH DefaultShell: each new connection reads it. */
function setDefaultShell(p: string | null): void {
  if (p === null) {
    reg(['delete', OPENSSH_KEY, '/v', 'DefaultShell', '/f'])
  } else {
    if (!fs.existsSync(p)) throw new Error(`${p} is not on this runner, so it cannot be the ssh shell of a round`)
    const r = reg(['add', OPENSSH_KEY, '/v', 'DefaultShell', '/t', 'REG_SZ', '/d', p, '/f'])
    if (r.status !== 0) throw new Error(`DefaultShell could not be set to ${p}: ${String(r.stderr)}`)
  }
  expect(readDefaultShell()).toBe(p)
}

/** This account's ssh config, which the app's ssh reads (it names no key
 *  itself): the one account's key at a time. Put back after the rounds. */
const SSH_CONFIG = path.join(os.homedir(), '.ssh', 'config')
let configAsFound: Buffer | null = null
function useKey(a: Account): void {
  const key = a.key.split('\\').join('/')
  if (/["\r\n]/.test(key)) throw new Error(`the key file's path cannot go in an ssh config: ${JSON.stringify(a.key)}`)
  fs.writeFileSync(SSH_CONFIG, `# tests/live/remote-windows-host.live.ts: the key of ${a.role}, for the app's own ssh\nHost 127.0.0.1\n  IdentityFile "${key}"\n  IdentitiesOnly yes\n`)
}

let helper: BundledHostHelper
const runner = nodeSshRunner(() => hosts.ssh || 'ssh')
let fakeCli = ''
let inUse = 0
const logs: string[] = []
const log = (line: string) => { logs.push(line) }

function memoryStore(): MachineStore {
  let v: unknown = null
  return { read: () => v, write: (x) => { v = JSON.parse(JSON.stringify(x)) } }
}

function machinesWith(store: MachineStore): RemoteMachines {
  return new RemoteMachines({ runner, store, bundled: async () => ({ ok: true, helpers: [helper] }), inUse: () => inUse, log })
}

async function until(what: string, ok: () => boolean, ms = 45_000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 100))
  }
}

/** `p`, or a failure naming `what` once `ms` have passed (beta.36 lane
 *  HOSTKILL): for an await of the app's own side that has no limit of its
 *  own, such as a tab's end. */
async function within<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`timed out after ${ms / 1000} s waiting for ${what}`)), ms) })
  try {
    return await Promise.race([p, late])
  } finally {
    clearTimeout(timer)
  }
}

/** How long a tab is given to end once it was closed or let go of. */
const TAB_END_MS = 60_000

/** A host reading, asked again until it says what is wanted. */
async function untilHost<T>(what: string, ask: () => T, ok: (v: T) => boolean, ms = 20_000): Promise<T> {
  const start = Date.now()
  for (;;) {
    const v = ask()
    if (ok(v)) return v
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what} (last: ${JSON.stringify(v)})`)
    await new Promise((r) => setTimeout(r, 1000))
  }
}

/** What a terminal printed, with the console's escape sequences taken out. */
// eslint-disable-next-line no-control-regex
const ESCAPES = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][0-9A-Za-z]|\x1b[=>78DEHM]/g
const shown = (s: string): string => s.replace(ESCAPES, '')

/** A tab of the test's own: what it printed, and how it ended. */
interface Tab { pty: RemoteHelperPty; text: () => string; exit: () => number | undefined }
function watch(pty: RemoteHelperPty): Tab {
  let out = ''
  let exit: number | undefined
  pty.onData((d) => { out += d })
  pty.onExit((e) => { exit = e.exitCode })
  return { pty, text: () => shown(out), exit: () => exit }
}

async function closeTab(t: Tab, file: string): Promise<void> {
  t.pty.kill()
  await within(t.pty.ended, TAB_END_MS, `${file}'s tab to end once it was closed`)
  inUse = 0
  if (OUT) fs.writeFileSync(path.join(OUT, `${file}.txt`), t.text())
}

/** The tab's route, as the app takes it for this machine (route.ts). */
function routeOf(m: RemoteMachineRecord, a: Account, o: { shellOnly: boolean; persistent: boolean; postCommand?: string; partner?: boolean; remotePath?: string }): Route {
  const ssh = { host: hosts.host, port: hosts.port, username: a.user, remotePath: o.remotePath ?? '', detachable: o.persistent, ...(o.postCommand ? { postCommand: o.postCommand } : {}) } as SSHOptions
  return routeSshTab({ platform: 'win32', ssh, shellOnly: o.shellOnly, machine: m, bundledSha256: () => helper.sha256, ...(o.partner ? { partner: true } : {}) })
}

function helperRoute(r: Route): Extract<Route, { via: 'helper' }> {
  if (r.via !== 'helper') throw new Error(`the route keeps it off the session helper: ${r.why}`)
  return r
}

/** The machine's device folder there, and its helper's three files. */
function deviceOf(m: RemoteMachineRecord): { dev: string; files: Array<{ path: string; sha256: string }> } {
  const h = remoteHelperCommands(m, 'rm0')
  const dev = h.store.replace(/\\store$/, '')
  const folder = path.win32.dirname(h.helperPath)
  return { dev, files: [{ path: h.helperPath, sha256: helper.sha256 }, ...(helper.extras ?? []).map((x) => ({ path: `${folder}\\${x.path.split('/').slice(1).join('\\')}`, sha256: x.sha256 }))] }
}

/** Every process on the machine whose command line holds `word` (the administrator's WMI read). */
function processesWith(word: string): Array<{ pid: number; name: string }> {
  const r = onHost(account('administrator'), TOOLS.processesWith(word))
  if (r.status !== 0) throw new Error(`the process list did not read: ${r.err}`)
  return [...TOOLS.readProcessesWith(r.out)]
}

function existsThere(a: Account, p: string): 'file' | 'dir' | 'none' {
  const r = onHost(a, TOOLS.exists([p]))
  if (r.status !== 0) throw new Error(`${p} was not read there: ${r.err}`)
  return TOOLS.readExists(r.out).get(p) ?? 'none'
}

/** One round's machine: its account, its list and its record. */
interface Round { name: string; a: Account; machines: RemoteMachines; store: MachineStore; m: RemoteMachineRecord }

/** E1: Add (the question first), then Check; the record and the three files there. */
async function addOn(name: string, a: Account, shell: ShellId): Promise<Round> {
  useKey(a)
  const store = memoryStore()
  const machines = machinesWith(store)
  const configs = [{ id: 'e2e', label: 'e2e host', sessionType: 'ssh', sshConfig: { host: hosts.host, port: hosts.port, username: a.user, remoteOs: 'windows' } }]
  const q = await machines.prepare(configs, 'e2e')
  expect(q.ok, JSON.stringify(q)).toBe(true)
  if (!q.ok) throw new Error('no question')
  note(`${name}-consent`, q)
  const r = await machines.add(q.token)
  note(`${name}-add`, r)
  expect(r.ok, r.message).toBe(true)
  const [m] = machines.list()
  note(`${name}-record`, m)
  expect([m.flavour, m.os, m.arch, m.outerShell]).toEqual(['windows', 'Windows', LEG.arch, shell])
  expect(m.helper.sha256).toBe(helper.sha256)
  if (shell === 'pwsh' || shell === 'git-bash') expect(m.outerShellPath?.toLowerCase()).toBe(SHELLS[shell].path?.toLowerCase())
  // The fake CLI, on each account's own Path (the administrator's too, since
  // lane L7 part 2b's fix round): the probe finds it there, and Check passes.
  expect(m.check.ok, m.check.detail).toBe(true)
  expect(m.claudePath?.toLowerCase()).toBe(fakeCli.toLowerCase())
  const checked = await machines.check(m.did)
  note(`${name}-check`, checked)
  expect(checked.ok, checked.message).toBe(true)
  // The three files there are the bundle's, by their hashes.
  const { dev, files } = deviceOf(machines.list()[0])
  if (mutant('file-changed', name)) expect(onHost(a, [`[IO.File]::WriteAllText(${psLiteral(files[1].path)}, 'x')`]).status).toBe(0)
  expect(files).toHaveLength(3)
  const sums = onHost(a, [...TOOLS.sha256(files.map((f) => f.path)), ...TOOLS.ownerAndAccess([dev])])
  expect(sums.status, sums.err).toBe(0)
  const got = TOOLS.readSha256(sums.out)
  for (const f of files) expect(got.get(f.path), f.path).toBe(f.sha256)
  note(`${name}-device-folder`, Object.fromEntries(TOOLS.readOwnerAndAccess(sums.out)))
  return { name, a, machines, store, m: machines.list()[0] }
}

/** E7: Remove; the device folder gone, and no process of it. */
async function removeOn(r: Round): Promise<void> {
  inUse = 0
  const { dev } = deviceOf(r.m)
  const done = await r.machines.remove(r.m.did)
  if (mutant('folder-left', r.name)) onHost(r.a, [`$null = [IO.Directory]::CreateDirectory(${psLiteral(dev)})`])
  note(`${r.name}-remove`, done)
  expect(done.ok, done.message).toBe(true)
  expect(r.machines.list()).toEqual([])
  await untilHost(`${r.name}'s device folder to go`, () => existsThere(r.a, dev), (v) => v === 'none')
  expect(processesWith(r.m.did)).toEqual([])
}

/**
 * 2.1.3-beta.31 (lane L18): what the sh probe's ssh gives on this machine under the round's ssh
 * shell, as Add's first question from a config that names no Remote OS runs it: its exit, how much
 * it printed, what ssh's standard error holds, and how ssh-exec.ts reads that end. A reading (and
 * one READING line in the job's log), for the unit fake (machines-windows-provision.test.ts
 * windowsHost) to answer as this machine does; run 47769726818 showed only that under cmd.exe it
 * ended with 255 and none of the lines sshFailure names. The sh probe writes nothing.
 */
async function shProbeReading(name: string, a: Account): Promise<ExecResult> {
  useKey(a)
  const r = await runScript(runner, { host: hosts.host, port: hosts.port, user: a.user }, 'probe', [newNonce(), newNonce(), newNonce()], { firstConnection: true })
  const reading = { code: r.code, stdoutBytes: Buffer.byteLength(r.stdout), stderr: r.stderr.slice(0, 600), timedOut: r.timedOut, unexplained: sshEndUnexplained(r), sshFailure: sshFailure(r) }
  note(`${name}-sh-probe`, reading)
  console.log(`READING ${LEG.id} ${name}-sh-probe ${JSON.stringify(reading)}`)
  return r
}

/**
 * 2.1.3-beta.43: the sh probe's exec as it is sent now (`sh -s`, its text on the input) and as it was
 * sent before (its text in the command), three of each in turn with the same ssh options, so the two
 * times are this machine's and this link's. A reading only.
 */
function shProbeTimes(name: string, a: Account): void {
  const values = [newNonce(), newNonce(), newNonce()]
  const ways = {
    before: { command: `/bin/sh -c '${scriptText('probe')}' aicc ${values.join(' ')}`, input: Buffer.alloc(0) },
    now: { command: scriptCommand('probe', values), input: Buffer.from(`${scriptText('probe')}\n`, 'ascii') },
  }
  const ms: { before: number[]; now: number[] } = { before: [], now: [] }
  const ends: { before: Array<number | null>; now: Array<number | null> } = { before: [], now: [] }
  for (let k = 0; k < 3; k++) for (const way of ['before', 'now'] as const) {
    const t = Date.now()
    const r = spawnSync(hosts.ssh || 'ssh', onHostArgs(a, ways[way].command), { input: ways[way].input, timeout: 60_000, windowsHide: true })
    ms[way].push(Date.now() - t)
    ends[way].push(r.status)
  }
  note(`${name}-sh-probe-times`, { ms, ends })
  console.log(`READING ${LEG.id} ${name}-sh-probe-times ${JSON.stringify({ ms, ends })}`)
}

/**
 * 2.1.3-beta.31 (lane L10's fix round): Add as a user makes it, from a config made in
 * the New Session dialog, which names no Remote OS. Every package carries every row, so its first
 * question is for a Linux machine or a Mac (machines.ts prepare, windows-probe.ts firstProbe): the
 * bundle here carries a Linux row beside the leg's Windows one, a stand-in whose file is not there
 * (nothing of it can be sent: a file is read only to install it). The machine is found to be
 * Windows, nothing is installed, and the question is asked again with the Windows files; that
 * answer adds it, a Windows record as E1's.
 */
async function addAskedAgainOn(name: string, a: Account, shell: ShellId): Promise<Round> {
  useKey(a)
  const store = memoryStore()
  const linuxRow = HOST_HELPER_ROWS.find((row) => row.id === 'linux-x64')!
  const sha = createHash('sha256').update('a Linux row that is not sent').digest('hex')
  // Its file is named beside the bundle's own helper (the bundle's folder), and is not there.
  const standIn: BundledHostHelper = { id: linuxRow.id, path: linuxRow.path, file: path.join(path.dirname(helper.file), `no-such-linux-helper-${sha.slice(0, 8)}`), version: helper.version, sha256: sha, size: 1, folder: `${helper.version}-${sha.slice(0, 12)}` }
  expect(fs.existsSync(standIn.file)).toBe(false)
  const machines = new RemoteMachines({ runner, store, bundled: async () => ({ ok: true, helpers: [standIn, helper] }), inUse: () => inUse, log })
  const configs = [{ id: 'dialog', label: 'dialog host', sessionType: 'ssh', sshConfig: { host: hosts.host, port: hosts.port, username: a.user, remotePath: '~' } }]
  const q = await machines.prepare(configs, 'dialog')
  note(`${name}-consent`, q)
  expect(q.ok, JSON.stringify(q)).toBe(true)
  if (!q.ok) throw new Error('no question')
  expect(q, 'the first question was for Windows').not.toHaveProperty('system')
  const first = await machines.add(q.token)
  note(`${name}-add-first`, first)
  expect(first.ok).toBe(false)
  expect(first.again, first.message).toBeDefined()
  expect(first.again!.system).toBe('windows')
  expect(machines.list(), 'a machine was added before the question was asked again').toEqual([])
  const second = await machines.add(first.again!.token)
  note(`${name}-add`, second)
  expect(second.ok, second.message).toBe(true)
  const [m] = machines.list()
  note(`${name}-record`, m)
  expect([m.flavour, m.os, m.arch, m.outerShell]).toEqual(['windows', 'Windows', LEG.arch, shell])
  expect(m.helper.sha256).toBe(helper.sha256)
  expect(m.check.ok, m.check.detail).toBe(true)
  return { name, a, machines, store, m }
}

/**
 * 2.1.3-beta.31 (plan step L10.2 and section 5's L10 tests): the spawn door's row
 * on this leg. A config made in the New Session dialog names no Remote OS. For the machine this
 * round added (its record, from Add on this host), main lays Windows over the config's block
 * (remote-helper machineSystems, shared/remote-os.ts withResolvedRemoteOs), and the door's two
 * rules on that block (ipc/pty-handlers.ts sshSchema: the user name and the folder, from
 * shared/remote-names.ts) take a drive path under the profile folder to a folder whose name holds
 * a space and an apostrophe, and still refuse &. The control: with no machine added the same
 * block keeps no Remote OS, and the POSIX rule refuses the drive path at its colon. The New
 * Session dialog, reading this machine's card (machineSystemsOfCards: its ssh shell, one name
 * per round's shell), takes the same folder.
 */
function doorRowOn(r: Round): void {
  const folder = `${r.m.home}\\O'Brien's Work`
  const dialogMade: { host: string; port: number; username: string; remotePath: string; remoteOs?: string } = { host: r.m.host, port: r.m.port, username: r.m.user, remotePath: folder }
  const door = (s: { username: string; remotePath: string; remoteOs?: string }) => ({
    user: usualPathUserNameProblem(s.username, s.remoteOs === 'windows'),
    folder: remoteFolderRefusal(s.remotePath, s.remoteOs === 'windows'),
  })
  setRemoteHelperDeps({ machines: r.machines } as unknown as RemoteHelperDeps)
  try {
    const systems = machineSystems()
    const laid = withResolvedRemoteOs(dialogMade, systems)
    const amp = withResolvedRemoteOs({ ...dialogMade, remotePath: `${r.m.home}\\a&b` }, systems)
    const bare = withResolvedRemoteOs(dialogMade, [])
    const cards = machineSystemsOfCards(r.machines.views(() => null))
    note(`${r.name}-door`, { systems, cards, folder, taken: door(laid), amp: door(amp).folder, control: door(bare).folder })
    expect(systems).toEqual([{ target: `${r.m.user}@${r.m.host}:${r.m.port}`, windows: true }])
    expect(laid.remoteOs).toBe('windows')
    expect(door(laid)).toEqual({ user: null, folder: null })
    expect(door(amp).folder).toContain('& (U+0026)')
    expect(bare.remoteOs).toBeUndefined()
    expect(door(bare).folder).toContain(': (U+003A)')
    expect(cards).toEqual(systems)
    expect(configFolderRefusal(folder, dialogMade, cards)).toBeNull()
  } finally {
    setRemoteHelperDeps(null)
  }
}

/** E2 (and E3 when `dropLink`): a Claude Code tab on the fake CLI, not kept. */
async function cliTabOn(r: Round, dropLink: boolean): Promise<void> {
  const m: RemoteMachineRecord = { ...r.m, claudePath: fakeCli, check: { at: Date.now(), ok: true } }
  const id = `e2e-${r.name}-cli`
  const route = helperRoute(routeOf(m, r.a, { shellOnly: false, persistent: false }))
  const plan = remoteLaunchOf(claudeRemoteLaunch, m, { model: 'e2e-model' }, null, () => true, remoteSessionId(id), 200, 30, true)
  inUse = 1
  const t = watch(new RemoteHelperPty({ appPtyId: id, machine: m, installId: r.machines.installId(), runner, spec: plan.spec, plan, log, kind: route.kind, ...(route.anchored ? { anchored: true } : {}) }))
  try {
    await until(`${id}'s banner`, () => t.text().includes('FAKE-CLI READY'))
    t.pty.write('hello\r')
    await until('the echo', () => t.text().includes('echo: hello'))
    t.pty.write('pwd\r')
    await until('its folder', () => t.text().includes(`cwd: ${m.home}`))
    // The host account's own environment (plan C11): its variable (the
    // accounts step gives one to each account, the runner's own
    // administrator account too since lane L7 part 2b's fix round), and
    // Windows' own names.
    t.pty.write('env ANTHROPIC_BASE_URL\r')
    await until('the account\'s variable', () => /env ANTHROPIC_BASE_URL=http:\/\/127\.0\.0\.1:\d+/.test(t.text()))
    t.pty.write('env SystemRoot\r')
    await until('SystemRoot', () => /env SystemRoot=[A-Za-z]:\\/i.test(t.text()))
    // The positive control of the holder reads that follow: while it runs,
    // the holder is found by its session.
    expect(processesWith(plan.helper.sid).length, 'the holder found by its session while it runs').toBeGreaterThan(0)
    if (dropLink) {
      // E3: the link's ssh on this computer killed at rest; the tab comes back on a new link by itself.
      const link = t.pty.linkPid
      expect(link).toBeGreaterThan(0)
      if (!mutant('link-not-dropped', r.name)) process.kill(link!)
      await until('a new link', () => t.pty.linkPid !== undefined && t.pty.linkPid !== link)
      t.pty.write('after\r')
      await until('input after the re-attach', () => t.text().includes('echo: after'))
      expect(t.exit()).toBeUndefined()
    }
  } finally {
    await closeTab(t, id)
  }
  // A closed tab ends its holder (term.end): no process of the session, and its folder gone.
  await untilHost(`${id}'s holder to end`, () => processesWith(plan.helper.sid), (v) => v.length === 0)
  await untilHost(`${id}'s folder to go`, () => existsThere(r.a, plan.helper.folder), (v) => v === 'none')
}

/** E4 and E12: an SSH Persistent tab let go as a quit does, listed and
 *  attached again by a new list over the same store (the hold's 3); then its
 *  holder's tree ended there, and the tab says it is over at once (the
 *  bridge's 3), never trying the link again. */
async function keptTabOn(r: Round): Promise<void> {
  const m: RemoteMachineRecord = { ...r.m, claudePath: fakeCli, check: { at: Date.now(), ok: true } }
  const id = `e2e-${r.name}-kept`
  const route = helperRoute(routeOf(m, r.a, { shellOnly: false, persistent: true }))
  note(`${r.name}-kept-route`, route.via === 'helper' ? { kind: route.kind, anchored: route.anchored ?? false, noReattach: route.noReattach ?? false, jobReading: m.jobReading ?? null } : route)
  // A machine that keeps a holder after its connection (the record's job reading, plan L5.6).
  expect([route.kind, route.anchored ?? false, route.noReattach ?? false]).toEqual(['until-ended', false, false])
  const plan = remoteLaunchOf(claudeRemoteLaunch, m, { model: 'e2e-model' }, null, () => true, remoteSessionId(id), 200, 30, true)
  const sid = plan.helper.sid
  inUse = 1
  const first = watch(new RemoteHelperPty({ appPtyId: id, machine: m, installId: r.machines.installId(), runner, spec: plan.spec, plan, log, kind: 'until-ended' }))
  let second: Tab | undefined
  // Set as the try's last line: the finally throws a late End only after a round that passed.
  let roundOk = false
  try {
    await until(`${id}'s banner`, () => first.text().includes('FAKE-CLI READY'))
    first.pty.write('before\r')
    await until('the echo', () => first.text().includes('echo: before'))
    // Let go, as Leave running and a quit do: no term.end.
    if (mutant('let-go-ends', r.name)) await within(first.pty.end(), TAB_END_MS, `${id}'s first tab's End`)
    else first.pty.kill()
    await within(first.pty.ended, TAB_END_MS, `${id}'s first tab to end once it was let go of`)
    inUse = 0
    await new Promise((res) => setTimeout(res, 3000))
    // The app's next start: a new list over the same store.
    const again = machinesWith(r.store)
    const mm: RemoteMachineRecord = { ...again.list()[0], claudePath: fakeCli, check: { at: Date.now(), ok: true } }
    const listed = await listKept({ runner, installId: again.installId(), log }, mm)
    expect(listed.ok, listed.ok ? '' : listed.why).toBe(true)
    if (!listed.ok) return
    const kept = listed.sessions.find((s) => s.session === sid)
    note(`${r.name}-kept-listing`, listed.sessions.map((s) => ({ sid: s.session, lifetime: s.lifetime ?? null, attached: s.attached, child: s.child })))
    expect([kept?.lifetime, kept?.attached, kept?.child]).toEqual(['until-ended', false, 'running'])
    ran('E4', `${r.name} (listed)`)
    inUse = 1
    const before = logs.length
    second = watch(new RemoteHelperPty({ appPtyId: id, machine: mm, installId: again.installId(), runner, spec: plan.spec, plan, log, kind: 'until-ended' }))
    await until('the replay', () => second!.text().includes('echo: before'))
    expect(second.pty.attachedToKept).toBe(true)
    expect(logs.slice(before)).toContain(`[remote-helper] ${sid}: a session kept for this tab runs on ${hosts.host}; attaching to it, nothing is launched`)
    second.pty.write('after\r')
    await until('input after the re-attach', () => second!.text().includes('echo: after'))
    ran('E4', r.name)
    // E12: the holder's tree ended on the machine.
    const recText = onHost(r.a, TOOLS.text([`${deviceOf(mm).dev}\\store\\${sid}.json`]))
    expect(recText.status, recText.err).toBe(0)
    const rec = JSON.parse([...TOOLS.readText(recText.out).values()][0] ?? 'null') as { pid?: unknown } | null
    expect(Number.isInteger(rec?.pid) && Number(rec?.pid) > 0, JSON.stringify(rec)).toBe(true)
    const logsBefore = logs.length
    if (mutant('holder-not-ended', r.name)) {
      process.kill(second.pty.linkPid!)
      await until('the tab to end', () => second!.exit() !== undefined, 30_000)
    }
    // What is ended there: the holder's tree. The fix round's E12 fault
    // reaches the tab's own reading: only the program under the holder ended
    // (the holder runs on), and the tab never reads "is over". (A second
    // one, the tab's link killed as the holder goes, is not a fault: the
    // first try reads the holder gone, a final error, and breaks before the
    // retry's log line, src/main/remote-helper/session.ts:1210 and 2177-2182;
    // run 47617824338 passed it, so it was taken out.)
    const under = onHost(account('administrator'), TOOLS.tree(Number(rec!.pid)))
    expect(under.status, under.err).toBe(0)
    const family = TOOLS.readTree(under.out, Number(rec!.pid))
    note(`${r.name}-kept-tree`, family)
    const program = family.find((p) => p.parent !== 0 && p.name.toLowerCase() === path.win32.basename(fakeCli).toLowerCase())
    expect(program, JSON.stringify(family)).toBeDefined()
    const victim = mutant('child-not-holder', r.name) ? program!.pid : Number(rec!.pid)
    // Beta.36 lane HOSTKILL: the tree is read again just before it is ended,
    // walked here (treeOf: each process made at or after its parent, so a
    // process that only names a dead parent's id is not taken in, as
    // vctip.exe was in run 48991976750), and each process is ended only
    // while its id still names the one the walk found (killTree).
    const fresh = onHost(account('administrator'), TOOLS.tree(victim))
    expect(fresh.status, fresh.err).toBe(0)
    const doomed = TOOLS.readTree(fresh.out, victim)
    // The root of this second walk must be the process the first one found:
    // killTree's re-check holds an id to the walk it is given, so a holder
    // that ended between the two reads, its id passed to a new process, would
    // otherwise be ended here as the holder (and E12 would still pass).
    const found = family.find((p) => p.pid === victim)
    expect(found?.created, `the first read gave process ${victim} no creation time: ${JSON.stringify(found ?? null)}`).toBeTruthy()
    expect(doomed[0]?.created, `the second read's root ${victim} is not the process the first read found (its id was taken by another one?): ${JSON.stringify(doomed[0] ?? null)} against ${JSON.stringify(found)}`).toBe(found!.created)
    const killed = onHost(account('administrator'), TOOLS.killTree(doomed))
    const tree = TOOLS.readKillTree(killed.out)
    note(`${r.name}-kept-killed`, { status: killed.status, ...tree, walked: doomed.map((p) => ({ pid: p.pid, name: p.name, created: p.created })), err: killed.err })
    expect(killed.status, killed.err).toBe(0)
    expect(tree.killed).toContain(victim)
    expect(tree.left).toEqual([])
    await until('the tab\'s end', () => second!.exit() !== undefined)
    expect(second.text()).toContain(`This tab's session on ${hosts.host} is over: no session helper holds it there any more`)
    // At its first try: no link was tried again.
    expect(logs.slice(logsBefore).filter((l) => l.includes(`${sid}: the link to`))).toEqual([])
    ran('E12', r.name)
    roundOk = true
  } finally {
    first.pty.kill()
    // Bounded too (lane HOSTKILL). A late End is always kept in the readings,
    // and it fails the round when the round itself passed (before the limit
    // an End that never settled hung to vitest's 300 s and failed it); over
    // the round's own failure it is only noted, never thrown over that one.
    let endLate: Error | undefined
    if (second) {
      try { await within(second.pty.end(), TAB_END_MS, `${id}'s second tab's End`) } catch (e) { endLate = e as Error }
    }
    inUse = 0
    if (OUT) fs.writeFileSync(path.join(OUT, `${id}.txt`), `${first.text()}\n-----\n${second?.text() ?? ''}`)
    if (endLate) {
      note(`${id}-end-in-cleanup`, endLate.message)
      if (roundOk) throw endLate
    }
  }
  const listed = await listKept({ runner, installId: r.machines.installId(), log }, r.m)
  expect(listed.ok && !listed.sessions.some((s) => s.session === sid)).toBe(true)
  await untilHost(`${id}'s folder to go`, () => existsThere(r.a, plan.helper.folder), (v) => v === 'none')
  await untilHost(`no process of ${id}`, () => processesWith(sid), (v) => v.length === 0)
}

/** What a round's shell is given and answers (plan C7, step L6.5): the
 *  post-connect commands, and the lines the test types after them. Each
 *  marker reads only once the shell expanded it, never in the echo of the
 *  typed line. `token` is a word on no command line. */
interface ShellTexts {
  /** A command that sets a variable and prints a line. */
  sets(token: string): string
  /** The line typed after it: the variable, the wrapper's own variable cleared, the folder. */
  readsBack: string
  /** What readsBack prints there. */
  readBack(home: string): string
  /** A command that prints a line, then runs a program for 120 s. */
  waits(token: string): string
  /** That program's process name. */
  program: string
  /** The line typed after Ctrl-C, and what it prints there. */
  afterStop: string
  stopped(home: string): string
  /** A command that prints a line, then exits 3. */
  exits(token: string): string
}

const SHELL_TEXTS: Readonly<Record<ShellId, ShellTexts>> = {
  cmd: {
    sets: (t) => `set "AICC_E2E_MARK=from-command" & echo T5:${t}`,
    readsBack: 'if defined AICC_POST_CONNECT (echo T8:%AICC_E2E_MARK%:SET:%CD%) else (echo T8:%AICC_E2E_MARK%:CLEAR:%CD%)',
    readBack: (home) => `T8:from-command:CLEAR:${home}`,
    waits: (t) => `echo T5:${t} & ping -n 120 127.0.0.1 > nul`,
    program: 'PING',
    afterStop: 'if defined AICC_POST_CONNECT (echo T6:SET:%CD%) else (echo T6:CLEAR:%CD%)',
    stopped: (home) => `T6:CLEAR:${home}`,
    exits: (t) => `echo T7:${t} & exit 3`,
  },
  powershell: {
    sets: (t) => `$env:AICC_E2E_MARK = 'from-command'; Write-Output ('T5:' + '${t}')`,
    readsBack: "Write-Output ('T8:' + $env:AICC_E2E_MARK + ':' + [string](Test-Path Env:AICC_POST_CONNECT) + ':' + [string](Test-Path Variable:aicc_post_connect) + ':' + $PWD.Path)",
    readBack: (home) => `T8:from-command:False:False:${home}`,
    waits: (t) => `Write-Output ('T5:' + '${t}'); ping.exe -n 120 127.0.0.1 > $null`,
    program: 'PING',
    afterStop: "Write-Output ('T6:' + [string](Test-Path Variable:aicc_post_connect) + ':' + $PWD.Path)",
    stopped: (home) => `T6:False:${home}`,
    exits: (t) => `Write-Output ('T7:' + '${t}'); exit 3`,
  },
  pwsh: {
    sets: (t) => `$env:AICC_E2E_MARK = 'from-command'; Write-Output ('T5:' + '${t}')`,
    readsBack: "Write-Output ('T8:' + $env:AICC_E2E_MARK + ':' + [string](Test-Path Env:AICC_POST_CONNECT) + ':' + [string](Test-Path Variable:aicc_post_connect) + ':' + $PWD.Path)",
    readBack: (home) => `T8:from-command:False:False:${home}`,
    waits: (t) => `Write-Output ('T5:' + '${t}'); ping.exe -n 120 127.0.0.1 > $null`,
    program: 'PING',
    afterStop: "Write-Output ('T6:' + [string](Test-Path Variable:aicc_post_connect) + ':' + $PWD.Path)",
    stopped: (home) => `T6:False:${home}`,
    exits: (t) => `Write-Output ('T7:' + '${t}'); exit 3`,
  },
  'git-bash': {
    sets: (t) => `export AICC_E2E_MARK=from-command; echo "T5:${t}"`,
    readsBack: 'echo "T8:$AICC_E2E_MARK:${AICC_POST_CONNECT-unset}:${aicc_post_connect-gone}:${AICC_POST_CONNECT_WRAPPER-unset}:$(pwd -W)"',
    readBack: (home) => `T8:from-command:unset:gone:unset:${home.split('\\').join('/')}`,
    waits: (t) => `echo "T5:${t}"; sleep 120`,
    program: 'sleep',
    afterStop: 'echo "T6:${AICC_POST_CONNECT-unset}:${aicc_post_connect-gone}:$(pwd -W)"',
    stopped: (home) => `T6:unset:gone:${home.split('\\').join('/')}`,
    exits: (t) => `echo "T7:${t}"; exit 3`,
  },
}

/** The mutation run's `wrapper-keeps-variable` fault, in each shell's own
 *  wrapper: the step that clears the wrapper's variable taken out (cmd.exe's
 *  `set`, PowerShell's `Remove-Item` in its encoded script, Git Bash's
 *  `unset` of its wrapper's variable). Throws when the text is not there, so
 *  the fault is never a silent no-op. */
function keepsItsVariable(spec: LaunchSpec): LaunchSpec {
  const cut = (text: string, part: string): string => {
    if (!text.includes(part)) throw new Error(`the wrapper fault finds no ${JSON.stringify(part)}`)
    return text.replace(part, '')
  }
  if (spec.line) return { ...spec, line: cut(spec.line, 'set "AICC_POST_CONNECT=" & ') }
  const at = spec.argv.indexOf('-EncodedCommand')
  if (at >= 0) {
    const text = cut(Buffer.from(spec.argv[at + 1], 'base64').toString('utf16le'), '; Remove-Item -LiteralPath Env:AICC_POST_CONNECT')
    return { ...spec, argv: [...spec.argv.slice(0, at + 1), Buffer.from(text, 'utf16le').toString('base64'), ...spec.argv.slice(at + 2)] }
  }
  const wrapperText = spec.env?.AICC_POST_CONNECT_WRAPPER
  if (wrapperText) return { ...spec, env: { ...spec.env, AICC_POST_CONNECT_WRAPPER: cut(wrapperText, 'unset AICC_POST_CONNECT_WRAPPER; ') } }
  throw new Error('the wrapper fault finds no wrapper in the tab\'s launch')
}

/** A Terminal only tab (or a partner) through the route and the helper. */
function plainTab(r: Round, id: string, postCommand?: string, partnerFolder?: string, token?: TokenStart): { t: Tab; sid: string } {
  const route = helperRoute(routeOf(r.m, r.a, { shellOnly: true, persistent: false, postCommand, partner: partnerFolder !== undefined }))
  // 2.1.3-beta.39 (lane LEG39, PR 3): the app's own composition (index.ts plainTerminalLaunchOf), which gives a cmd.exe command's file too.
  const launch = plainTerminalLaunchOf(id, { ...(postCommand ? { postCommand } : {}), remotePath: mutant('partner-in-home', r.name) ? undefined : partnerFolder }, r.m, {}, 200, 30)
  const made = launch.spec
  const built = mutant('wrapper-keeps-variable', r.name) && postCommand ? keepsItsVariable(made) : made
  const spec = token ? tokenStartSpec(r.m, built, token) : built
  note(`${id}-argv`, { argv: spec.argv, line: spec.line ?? null, cwd: spec.cwd })
  inUse = 1
  const pty = new RemoteHelperPty({ appPtyId: id, machine: r.m, installId: r.machines.installId(), runner, spec, kind: route.kind, log, ...(launch.files.length > 0 ? { ownFiles: launch.files } : {}) })
  return { t: watch(pty), sid: pty.sid }
}

/** Types `line` each second until the tab prints `want` (a line typed as a
 *  signal lands may be dropped by the console). A wait that runs out says what
 *  it wanted and the end of what the tab printed, so the answer it got is in
 *  the report. */
async function askUntil(t: Tab, line: string, want: string, what: string, ms = 30_000): Promise<void> {
  const deadline = Date.now() + ms
  while (!t.text().includes(want)) {
    if (t.exit() !== undefined) throw new Error(`the tab ended (exit ${t.exit()}) before ${what}`)
    if (Date.now() > deadline) throw new Error(`no answer: ${what}; wanted ${JSON.stringify(want)}, the tab printed last ${JSON.stringify(t.text().slice(-600))}`)
    t.pty.write(`${line}\r`)
    await new Promise((res) => setTimeout(res, 1000))
  }
}

/** 2.1.3-beta.44: a setup token under the round's shell. The program started there has it in its environment; no argument of
 *  any process on the machine, and no file of the account's helper folders or its temporary folder, holds it. The value is made up,
 *  and only its last eight characters are printed. */
async function tokenOn(r: Round, shell: ShellId): Promise<void> {
  const tail = randomBytes(48).toString('base64url')
  const id = `e2e-${r.name}-token`
  const { t, sid } = plainTab(r, id, undefined, undefined, { name: 'CLAUDE_CODE_OAUTH_TOKEN', value: `sk-ant-oat01-${tail}`, clears: ['ANTHROPIC_API_KEY'], email: 'someone@example.com' })
  const ends: Readonly<Record<ShellId, string>> = {
    cmd: 'echo T9:%CLAUDE_CODE_OAUTH_TOKEN:~-8%',
    powershell: "Write-Output ('T9:' + $env:CLAUDE_CODE_OAUTH_TOKEN.Substring($env:CLAUDE_CODE_OAUTH_TOKEN.Length - 8))",
    pwsh: "Write-Output ('T9:' + $env:CLAUDE_CODE_OAUTH_TOKEN.Substring($env:CLAUDE_CODE_OAUTH_TOKEN.Length - 8))",
    'git-bash': 'echo "T9:${CLAUDE_CODE_OAUTH_TOKEN: -8}"',
  }
  try {
    await askUntil(t, ends[shell], `T9:${tail.slice(-8)}`, 'the value in the program\'s environment')
    // The read finds the holder by its session, so it would find a command line with the value.
    expect(processesWith(sid).length).toBeGreaterThan(0)
    expect(processesWith(tail.slice(0, 32))).toEqual([])
    // Three folders of the account there: the helper's own, %LOCALAPPDATA%\aicc (the device folder's parent: the owner file, the
    // helper's copy, the holders' store and session files); ~\.aicc\accounts, the sign-in folders of the accounts; and the
    // temporary folder.
    const folders = [path.win32.dirname(deviceOf(r.m).dev), `${r.m.home}\\.aicc\\accounts`, `${r.m.home}\\AppData\\Local\\Temp`]
    const look = onHost(account('administrator'), [
      `foreach($w in @('aicc-owner','${tail}')){$n=0;foreach($d in @(${folders.map((f) => psLiteral(f)).join(',')})){if(Test-Path -LiteralPath $d){$n+=@(Get-ChildItem -LiteralPath $d -Recurse -File -Force -ErrorAction SilentlyContinue | Select-String -SimpleMatch -List -Pattern $w -ErrorAction SilentlyContinue).Count}};Write-Output ('FOUND:'+$n)}`,
    ])
    expect(look.status, look.err).toBe(0)
    const found = [...String(look.out).matchAll(/FOUND:(\d+)/g)].map((m) => Number(m[1]))
    // The first word is one the helper's own folder holds (the owner file), which proves the files are read.
    expect(found[0]).toBeGreaterThan(0)
    expect(found[1]).toBe(0)
  } finally {
    await closeTab(t, id)
  }
  await untilHost('its holder to end', () => processesWith(sid), (v) => v.length === 0)
}

/** E5 under the round's shell: the wrapper run in that shell, as step L6.5 builds it. */
async function wrappersOn(r: Round, shell: ShellId): Promise<void> {
  const x = SHELL_TEXTS[shell]
  const home = r.m.home
  const token = `aicc-e2e-${shell}-${Date.now().toString(36)}`
  const readingsOf: Record<string, unknown> = {}
  // 1. A command that sets a variable: run first, the shell after it keeps
  //    the variable, the wrapper's own variable is gone, and the command is
  //    on no process's command line.
  {
    // The positive control (review MAJOR 5): a command line that holds the
    // round's word is found by the same read.
    const control = onHost(account('administrator'), TOOLS.controlWith(token))
    expect(control.status, control.err).toBe(0)
    const controlPid = TOOLS.readControl(control.out)
    readingsOf.control = { pid: controlPid, found: TOOLS.readProcessesWith(control.out) }
    expect(TOOLS.readProcessesWith(control.out).map((p) => p.pid), 'the control\'s cmd.exe, found by the word on its command line').toContain(controlPid)
    // Beta.36 lane HOSTKILL: the control's script ends nothing; its cmd.exe
    // and what that started are walked here from the list it read (treeOf)
    // and ended by killTree, each only while its id still names that process.
    const controlTree = TOOLS.readTree(control.out, controlPid!)
    const ended = onHost(account('administrator'), TOOLS.killTree(controlTree))
    readingsOf.controlEnded = { status: ended.status, walked: controlTree.map((p) => ({ pid: p.pid, name: p.name })), ...TOOLS.readKillTree(ended.out) }
    expect(ended.status, ended.err).toBe(0)
    await untilHost('the control to end', () => processesWith(token), (v) => v.length === 0)
    const { t, sid } = plainTab(r, `e2e-${r.name}-pc-sets`, x.sets(token))
    try {
      await until('the command to run', () => t.text().includes(`T5:${token}`))
      await askUntil(t, x.readsBack, x.readBack(home), 'the shell after the command')
      // And the holder, by its session, while the tab runs.
      expect(processesWith(sid).length, 'the holder found by its session while it runs').toBeGreaterThan(0)
      expect(processesWith(token)).toEqual([])
      if (shell === 'git-bash') {
        // The shell after it is `$BASH -i`: interactive, not a login shell (GIT_BASH_PLAIN_WRAPPER).
        await askUntil(t, 'shopt -q login_shell && echo "T8L:$((1+0))" || echo "T8L:$((0+0))"; case $- in *i*) echo "T8I:$((1+0))";; esac', 'T8I:1', 'the shell\'s flags')
        expect(t.text()).toContain('T8L:0')
      }
      t.pty.write('exit\r')
      await until('the tab to end at exit', () => t.exit() !== undefined)
      readingsOf.sets = { exit: t.exit() }
    } finally {
      await closeTab(t, `e2e-${r.name}-pc-sets`)
    }
    await untilHost('its holder to end', () => processesWith(sid), (v) => v.length === 0)
  }
  // 2. Ctrl-C while the command's program runs: the tab is left at the shell, not ended.
  {
    const { t, sid } = plainTab(r, `e2e-${r.name}-pc-stop`, x.waits(token))
    try {
      await until('the command to run', () => t.text().includes(`T5:${token}`))
      const program = await untilHost(`the command's ${x.program} to run there`, () => {
        const p = onHost(r.a, TOOLS.processesNamed(x.program))
        return p.status === 0 ? TOOLS.readProcessesNamed(p.out).length : -1
      }, (n) => n > 0)
      if (!mutant('no-ctrl-c', r.name)) t.pty.write('\x03')
      // A Ctrl-C pressed just as a program starts can be missed (the Feature Guide's known issue: press Ctrl-C again). Run 49660967020
      // missed it once under Windows PowerShell on windows-arm64, so the round presses it again as a user does, every 10 s while no
      // shell has answered; the fault that sends none (`no-ctrl-c`) still sends none.
      const again = mutant('no-ctrl-c', r.name) ? undefined : setInterval(() => { if (!t.text().includes(x.stopped(home))) t.pty.write('\x03') }, 10_000)
      try {
        await askUntil(t, x.afterStop, x.stopped(home), 'a shell after Ctrl-C', 45_000)
      } finally {
        if (again) clearInterval(again)
      }
      expect(t.exit()).toBeUndefined()
      const left = onHost(r.a, TOOLS.processesNamed(x.program))
      readingsOf.stopped = { programsBefore: program, programsAfter: TOOLS.readProcessesNamed(left.out).length }
      // A read that did not answer would list nothing (review MINOR 6).
      expect(left.status, left.err).toBe(0)
      expect(TOOLS.readProcessesNamed(left.out)).toEqual([])
    } finally {
      await closeTab(t, `e2e-${r.name}-pc-stop`)
    }
    await untilHost('its holder to end', () => processesWith(sid), (v) => v.length === 0)
  }
  // 3. `exit 3` in the command ends the tab with 3, no shell after it.
  {
    const { t, sid } = plainTab(r, `e2e-${r.name}-pc-exit`, mutant('exit-4', r.name) ? x.exits(token).replace('exit 3', 'exit 4') : x.exits(token))
    try {
      await until('the command to run', () => t.text().includes(`T7:${token}`))
      await until('the tab to end', () => t.exit() !== undefined)
      readingsOf.exits = { exit: t.exit() }
      expect(t.exit()).toBe(3)
    } finally {
      await closeTab(t, `e2e-${r.name}-pc-exit`)
    }
    await untilHost('its holder to end', () => processesWith(sid), (v) => v.length === 0)
  }
  // 4. Git Bash only: `cmd //c` and a `/x` value, as Git Bash passes them to
  //    a Windows program, and the app's reader of such a command (step
  //    L6.5, lane L6's second fix round) against what the shell did.
  if (shell === 'git-bash') {
    const command = mutant('msys-single-slash', r.name) ? 'cmd /c echo T9 /x; echo "T10:$((5+5))"' : 'cmd //c echo T9 /x; echo "T10:$((5+5))"'
    const reader = windowsCommandOpensShell(command, 'git-bash')
    const { t, sid } = plainTab(r, `e2e-${r.name}-pc-msys`, command)
    try {
      await until('the shell after the command', () => t.text().includes('T10:10'))
      const t9 = t.text().split(/\r?\n/).find((l) => /^T9 /.test(l.trim()))?.trim() ?? null
      readingsOf.msys = { command, readerSaysOpensShell: reader, cmdPrinted: t9 }
      // cmd.exe took `//c` as /c: it printed and ended, and bash went on.
      // The `/x` value reached it as a drive path (`X:/`): Git Bash's own
      // argument conversion for a Windows program, as for a command typed
      // into it, which the wrapper does not change.
      expect(t9, t.text()).toBe('T9 X:/')
      expect(reader).toBe(false)
    } finally {
      await closeTab(t, `e2e-${r.name}-pc-msys`)
    }
    await untilHost('its holder to end', () => processesWith(sid), (v) => v.length === 0)
  }
  note(`${r.name}-wrappers`, readingsOf)
  ran('E5', r.name)
}

/**
 * E13 (2.1.3-beta.39, lane LEG39 PR 3): a CLI tab's post-connect command on a cmd.exe or Git Bash machine, run from a FILE of the
 * session's folder as that shell runs a typed line, and the CLI started after it with the environment it left. The fake CLI reads its
 * own environment (`env NAME`) and its own arguments (`argv`). cmd.exe: the prompt's rules, not a batch file's (a lone % stays,
 * %NAME% expands once, `rem` takes its own line, `if` works, and a `chcp` of the command's own does not end the step). A cmd.exe
 * command with none of that (no %) keeps the one-line form of E5, and a Terminal only tab's is E13's fourth round. A letter outside
 * ASCII is read under UTF-8 (printed back by the command; the variables it sets come back through the machine's code page, which E13
 * does not pin). A variable the launch gives the CLI and the command never touches (INHERITED_HOME, with letters the console's code page
 * lacks) reaches the CLI byte for byte, also after a `chcp 65001` of the command's own (fix round 2: the step once read every variable
 * back through the console's code page). Git Bash: its bash's own rules, and the
 * CLI's arguments reach it as the launch gave them (nothing went through bash). What the account's own ~/.bashrc exports reaches the CLI
 * too (the review of 16 Dec 2026: the baseline is written before bash reads it), an exported function and a value of two lines in it do
 * not (they are left out of the dump, and the tab starts all the same). The command is on no process's command line; both
 * files are emptied once the step ran (they may hold secrets). A command that fails starts no CLI and says so; one that
 * runs `exit` ends the tab with its status.
 */
/** A value the launch gives the CLI and a post-connect command never touches: letters outside the OEM code pages of the runners (437), as a profile folder may hold. */
const INHERITED_HOME = 'C:\\Users\\Jos\u00e9 \u0141ukasz'
/**
 * The throwaway account's own ~/.bashrc for the Git Bash round: a plain export, an exported function and a value of two lines, for an
 * INTERACTIVE shell only, as an account's file usually has it (Ubuntu's starts that way). The first run of this round (49700916563, an
 * unguarded file) had the two-line value in the CLI, which the step leaves out of what it hands over: so it came by another way, most likely
 * as the helper's own environment, started by an ssh shell that read this file. A guarded file is read by the step's interactive bash only,
 * so only the step can hand these over, and a CLI that has them proves it did.
 */
const E13_BASHRC = ['case $- in', '  *i*)', '    export AICC_E2E_RC=from-bashrc', '    c_fn() { echo hi; }', '    export -f c_fn', "    export AICC_E2E_ML=$'line1\\nline2'", '    ;;', 'esac'].join('\n') + '\n'
const BASHRC_PATH = "[IO.Path]::Combine([Environment]::GetFolderPath('UserProfile'), '.bashrc')"
async function postFileOn(r: Round, shell: ShellId): Promise<void> {
  const m: RemoteMachineRecord = { ...r.m, claudePath: fakeCli, check: { at: Date.now(), ok: true } }
  const ssh = { host: hosts.host, port: hosts.port, username: r.a.user, remotePath: '~', detachable: false } as SSHOptions
  const cmdText = [
    'set "AICC_E2E_MARK=from-command"',
    'set AICC_E2E_PCT=100%',
    'set AICC_E2E_NAME=%COMPUTERNAME:~0,0%x%%',
    'rem set AICC_E2E_REM=1 & echo SHOULD-NOT-RUN',
    'if exist "%SystemRoot%" (set AICC_E2E_IF=yes) else (set AICC_E2E_IF=no)',
    // The review's BLOCKER (run 49644973592): a chcp, the file's first line or the command's own, ended the step early.
    'chcp 437>nul',
    // The fix round 2 (the independent review): a command that moves the console to UTF-8 must not make an inherited value arrive as other letters.
    'chcp 65001>nul',
    'set "AICC_E2E_AFTER=ran-after-chcp"',
  ].join('\n')
  const bashText = ['export AICC_E2E_MARK=from-command', 'export AICC_E2E_PCT=100%', "export AICC_E2E_Q='a b'", 'export PATH="$PATH:/usr/local/aicc-e2e"', 'cd /c/Windows'].join('\n')
  const wants: Array<[string, string]> = shell === 'cmd'
    ? [['AICC_E2E_MARK', 'from-command'], ['AICC_E2E_PCT', '100%'], ['AICC_E2E_NAME', 'x%%'], ['AICC_E2E_IF', 'yes'], ['AICC_E2E_AFTER', 'ran-after-chcp'], ['AICC_E2E_HOME', INHERITED_HOME]]
    : [['AICC_E2E_MARK', 'from-command'], ['AICC_E2E_PCT', '100%'], ['AICC_E2E_Q', 'a b'], ['AICC_E2E_HOME', INHERITED_HOME], ['AICC_E2E_RC', 'from-bashrc']]
  const unsets = shell === 'cmd'
    ? ['AICC_E2E_REM', 'AICC_STEP_FOLDER', 'AICC_DONE', 'AICC_S', 'AICC_SESSION_FOLDER', 'AICC_POST_CONNECT']
    : ['AICC_STEP_FOLDER', 'AICC_DONE', 'AICC_S', 'AICC_SESSION_FOLDER', 'AICC_POST_CONNECT', 'AICC_E2E_ML']
  const tabOf = (id: string, postCommand: string): { plan: ReturnType<typeof remoteLaunchOf>; t: Tab } => {
    const route = helperRoute(routeOf(m, r.a, { shellOnly: false, persistent: false, postCommand }))
    const plan = remoteLaunchOf(claudeRemoteLaunch, m, { model: 'e2e-model', ssh: { ...ssh, postCommand } }, null, () => true, remoteSessionId(id), 200, 30, true)
    // The launch's own environment carries a variable the command never touches (INHERITED_HOME).
    let spec = { ...plan.spec, env: { ...plan.spec.env, AICC_E2E_HOME: INHERITED_HOME } }
    // The mutation run's faults: the step read as a batch file would be (a lone % lost), and the environment it left not taken back.
    if (mutant('batch-rules', r.name) && spec.line) spec = { ...spec, line: spec.line.replace(/"[^"]*cmd\.exe" \/d \/v:on \/c type "!AICC_STEP_FOLDER!(\\post-connect\.txt)" \| "[^"]*cmd\.exe" \/d \/q \/k "@echo off"/, 'call "%AICC_STEP_FOLDER%$1"') }
    if (mutant('drop-env', r.name) && spec.line) spec = { ...spec, line: spec.line.replace(/\(for \/f "usebackq eol== delims=" %a in \(.*?set "%a"\)\) & set "AICC_K=" & /, '') }
    note(`${id}-line`, { argv: spec.argv, line: spec.line ?? null, ownFiles: (plan.ownFiles ?? []).map((f) => f.name) })
    inUse = 1
    return { plan, t: watch(new RemoteHelperPty({ appPtyId: id, machine: m, installId: r.machines.installId(), runner, spec, plan: { ...plan, spec }, log, kind: route.kind, ...(route.anchored ? { anchored: true } : {}) })) }
  }
  const readingsOf: Record<string, unknown> = {}
  // 1. The command ran as typed; the CLI started after it with what it left. Under Git Bash the account's own ~/.bashrc exports a value, a function
  //    and a value of two lines first; the file is the throwaway account's and goes at the end of the round, whatever happened in it.
  if (shell === 'git-bash') {
    const put = onHost(r.a, [`[IO.File]::WriteAllText(${BASHRC_PATH}, ${psLiteral(E13_BASHRC)})`])
    expect(put.status, put.err).toBe(0)
  }
  try {
    const id = `e2e-${r.name}-pcfile`
    const { plan, t } = tabOf(id, shell === 'cmd' ? cmdText : bashText)
    try {
      await until(`${id}'s banner`, () => t.text().includes('FAKE-CLI READY'), 90_000)
      expect(t.text(), 'a rem line ran its & part').not.toContain('SHOULD-NOT-RUN')
      // A function and a value of two lines in the environment must not make the take read a continuation line as a name.
      expect(t.text(), 'no line of a value was read as a name').not.toMatch(/Environment variable .* not defined/)
      for (const [name, value] of wants) {
        t.pty.write(`env ${name}\r`)
        await until(`env ${name}`, () => t.text().includes(`env ${name}=${value}`))
      }
      for (const name of unsets) {
        t.pty.write(`env ${name}\r`)
        await until(`env ${name} unset`, () => t.text().includes(`env ${name} unset`))
      }
      if (shell === 'git-bash') {
        t.pty.write('env PATH\r')
        await until('the PATH the command extended', () => /env PATH=.*usr\\local\\aicc-e2e(\r|\n|$)/.test(t.text()))
      }
      // The CLI's own arguments reached it as the launch gave them.
      t.pty.write('argv\r')
      await until('argv', () => /argv \d+: /.test(t.text()))
      const argvLine = /argv \d+: ([0-9a-f,]*)/.exec(t.text())?.[1] ?? ''
      const gave = plan.first.args.map((a) => Buffer.from(a, 'utf8').toString('hex'))
      expect(argvLine.split(',').slice(1), t.text()).toEqual(gave)
      t.pty.write('pwd\r')
      await until('its folder', () => t.text().includes(`cwd: ${m.home}`))
      // Both files are emptied while the CLI runs (the step's files may hold secrets), and no process holds the command.
      const files = onHost(r.a, TOOLS.text([`${plan.helper.folder}\\post-connect.txt`, `${plan.helper.folder}\\post-env.txt`]))
      expect(files.status, files.err).toBe(0)
      const texts = TOOLS.readText(files.out)
      const fileText = texts.get(`${plan.helper.folder}\\post-connect.txt`) ?? ''
      const envText = texts.get(`${plan.helper.folder}\\post-env.txt`) ?? ''
      readingsOf.files = { file: fileText.split(/\r?\n/).slice(0, 3), envBytes: envText.length }
      expect(fileText.trim(), 'the command file is emptied once the step ran').toBe('')
      expect(envText.trim(), 'the environment file is emptied once taken').toBe('')
      expect(processesWith('AICC_E2E_PCT'), 'the command is on no process command line').toEqual([])
    } finally {
      await closeTab(t, id)
    }
    await untilHost(`${id}'s holder to end`, () => processesWith(plan.helper.sid), (v) => v.length === 0)
    await untilHost(`${id}'s folder to go`, () => existsThere(r.a, plan.helper.folder), (v) => v === 'none')
  } finally {
    if (shell === 'git-bash') onHost(r.a, [`$f = ${BASHRC_PATH}; if ([IO.File]::Exists($f)) { [IO.File]::Delete($f) }`])
  }
  // 2. A command that fails starts no CLI and says so; the tab is a plain shell that ends at exit.
  {
    const id = `e2e-${r.name}-pcfile-fail`
    const { plan, t } = tabOf(id, shell === 'cmd' ? 'echo 100%\ncmd /c exit 7' : 'false')
    try {
      await until('the failed command\'s line', () => t.text().includes('The post-connect command failed, so'), 90_000)
      expect(t.text()).not.toContain('FAKE-CLI READY')
      // A line typed as a signal may be dropped by the console: typed again each second until the shell takes it.
      const deadline = Date.now() + 30_000
      while (t.exit() === undefined && Date.now() < deadline) {
        t.pty.write('exit\r')
        await new Promise((res) => setTimeout(res, 1000))
      }
      expect(t.exit(), 'the plain shell ended at exit').toBeDefined()
    } finally {
      await closeTab(t, id)
    }
    await untilHost(`${id}'s holder to end`, () => processesWith(plan.helper.sid), (v) => v.length === 0)
  }
  // 3. `exit 3` in the command ends the tab with 3 and starts no CLI.
  {
    const id = `e2e-${r.name}-pcfile-exit`
    const { plan, t } = tabOf(id, mutant('exit-4', r.name) ? (shell === 'cmd' ? 'echo 100%\nexit 4' : 'exit 4') : (shell === 'cmd' ? 'echo 100%\nexit 3' : 'exit 3'))
    try {
      await until('the tab to end', () => t.exit() !== undefined, 90_000)
      readingsOf.exit = { exit: t.exit() }
      expect(t.exit()).toBe(3)
      expect(t.text()).not.toContain('FAKE-CLI READY')
    } finally {
      await closeTab(t, id)
    }
    await untilHost(`${id}'s holder to end`, () => processesWith(plan.helper.sid), (v) => v.length === 0)
  }
  // 4. A letter outside ASCII, cmd.exe: the file is read under code page 65001 (set on the line before the step), so the command's own
  //    `echo` prints it back right and its lines after it run; the CLI starts.
  if (shell === 'cmd') {
    const id = `e2e-${r.name}-pcfile-wide`
    const { plan, t } = tabOf(id, 'set AICC_E2E_PCT=100%\necho W:Zo\u00eb\nset "AICC_E2E_AFTER=ran-after-wide"')
    try {
      await until(`${id}'s banner`, () => t.text().includes('FAKE-CLI READY'), 90_000)
      expect(t.text(), 'the letter outside ASCII, read from the file').toContain('W:Zo\u00eb')
      t.pty.write('env AICC_E2E_AFTER\r')
      await until('env AICC_E2E_AFTER', () => t.text().includes('env AICC_E2E_AFTER=ran-after-wide'))
      // The inherited value arrives unchanged on the wide path too (read under code page 65001).
      t.pty.write('env AICC_E2E_HOME\r')
      await until('env AICC_E2E_HOME', () => t.text().includes(`env AICC_E2E_HOME=${INHERITED_HOME}`))
    } finally {
      await closeTab(t, id)
    }
    await untilHost(`${id}'s holder to end`, () => processesWith(plan.helper.sid), (v) => v.length === 0)
  }
  // 5. A Terminal only tab's command that holds %, cmd.exe: the step runs, the shell after it has what the command set and the folder it
  //    left, and the step's own variable is gone (what the review found lost by a child cmd.exe: the one-line form is kept for the rest).
  if (shell === 'cmd') {
    const id = `e2e-${r.name}-pcfile-plain`
    const { t, sid } = plainTab(r, id, 'set AICC_E2E_PCT=100%\nset "AICC_E2E_AFTER=ran-in-plain"')
    try {
      await askUntil(t, 'if defined AICC_STEP_FOLDER (echo T9:SET:%AICC_E2E_PCT%:%AICC_E2E_AFTER%) else (echo T9:CLEAR:%AICC_E2E_PCT%:%AICC_E2E_AFTER%)', 'T9:CLEAR:100%:ran-in-plain', 'the shell after the step')
      t.pty.write('exit\r')
      await until('the tab to end at exit', () => t.exit() !== undefined)
    } finally {
      await closeTab(t, id)
    }
    await untilHost(`${id}'s holder to end`, () => processesWith(sid), (v) => v.length === 0)
  }
  note(`${r.name}-postfile`, readingsOf)
  ran('E13', r.name)
}

/**
 * E14 (2.1.3-beta.39, lane CPC39): a container config's own post-connect command runs on its MACHINE first, as a one-shot step of its own
 * through the session helper, and the tab enters its container only on the step's exit status 0. The step is the app's own launch
 * (session.ts machineStepLaunchSpec, the form the container tab's start builds), started here as a tab of its own (asStep: its end with no
 * status is read as a failure, never as 0), by the shell this machine's ssh runs commands in: cmd.exe's one line, and its file for a command
 * that holds a %, Windows PowerShell's and PowerShell 7's encoded script, Git Bash's wrapper. Each round: a command that succeeds ends the
 * step with 0 and its output was on the tab; one that fails ends it with 3, its own status; a command that holds a marker, while it runs, is
 * on no process's command line; cmd.exe's file, while the step runs, is the command, and once the step ran it is emptied (the file may hold
 * secrets). The step's holder and its folder are gone once it ended.
 */
const MARK = 'AICC-E14-MARK'
/** The command that prints `what` and then waits `secs` seconds (to read the machine while the step runs), by shell; a % in it makes cmd.exe's file form. */
const stepWaits = (shell: ShellId, what: string, secs: number, pct = false): string => {
  if (shell === 'cmd') return `echo ${what}${pct ? ' 100%' : ''} & ping -n ${secs + 1} 127.0.0.1 >nul`
  if (shell === 'git-bash') return `echo ${what}; sleep ${secs}`
  return `Write-Output '${what}'; Start-Sleep -Seconds ${secs}`
}
const stepPrints = (shell: ShellId, what: string, pct = false): string => (shell === 'cmd' ? `echo ${what}${pct ? ' 100%' : ''}` : shell === 'git-bash' ? `echo ${what}` : `Write-Output '${what}'`)
function stepTab(r: Round, id: string, command: string): { t: Tab; sid: string; folder: string } {
  const sid = remoteSessionId(stepPtyId(id))
  const how = postConnectShell(r.m)
  if (how === undefined || how === 'sh') throw new Error(`no step form for the ${r.name} round's machine`)
  const folder = remoteHelperCommands(r.m, sid).folder
  const made = machineStepLaunchSpec(r.m, command, how, {}, 200, 30, folder)
  note(`${id}-step`, { argv: made.spec.argv, line: made.spec.line ?? null, cwd: made.spec.cwd, files: made.files.map((f) => f.name) })
  inUse = 1
  const pty = new RemoteHelperPty({ appPtyId: stepPtyId(id), machine: r.m, installId: r.machines.installId(), runner, spec: made.spec, kind: 'away', log, asStep: true, programName: 'its post-connect command', ...(made.files.length > 0 ? { ownFiles: made.files } : {}) })
  return { t: watch(pty), sid, folder }
}
async function machineStepOn(r: Round, shell: ShellId): Promise<void> {
  const readingsOf: Record<string, unknown> = {}
  // 1. A command that succeeds: its output is on the tab and the step ends with 0; its holder and its folder are gone.
  {
    const id = `e2e-${r.name}-step-ok`
    const { t, sid, folder } = stepTab(r, id, stepPrints(shell, 'E14-STEP-RAN'))
    try {
      await until('the step to end', () => t.exit() !== undefined, 90_000)
      readingsOf.ok = { exit: t.exit() }
      expect(t.text()).toContain('E14-STEP-RAN')
      expect(t.exit()).toBe(0)
    } finally {
      await closeTab(t, id)
    }
    await untilHost(`${id}'s holder to end`, () => processesWith(sid), (v) => v.length === 0)
    await untilHost(`${id}'s folder to go`, () => existsThere(r.a, folder), (v) => v === 'none')
  }
  // 2. A command that fails: the step ends with the command's own status, 3, and what it printed before is on the tab.
  {
    const id = `e2e-${r.name}-step-fail`
    const { t, sid } = stepTab(r, id, `${stepPrints(shell, 'E14-BEFORE')}${shell === 'cmd' ? ' & ' : '; '}exit 3`)
    try {
      await until('the step to end', () => t.exit() !== undefined, 90_000)
      readingsOf.fail = { exit: t.exit() }
      expect(t.text()).toContain('E14-BEFORE')
      expect(t.exit()).toBe(3)
    } finally {
      await closeTab(t, id)
    }
    await untilHost(`${id}'s holder to end`, () => processesWith(sid), (v) => v.length === 0)
  }
  // 3. While the step runs, its command is on no process's command line (the helper, the shell and the launch hold it by name only).
  {
    const id = `e2e-${r.name}-step-wait`
    const { t, sid } = stepTab(r, id, stepWaits(shell, MARK, 25))
    try {
      await until('the command to print', () => t.text().includes(MARK), 90_000)
      expect(t.exit(), 'the step is still running').toBeUndefined()
      expect(processesWith(MARK), 'the command is on no process command line').toEqual([])
    } finally {
      await closeTab(t, id)
    }
    await untilHost(`${id}'s holder to end`, () => processesWith(sid), (v) => v.length === 0)
  }
  // 4. cmd.exe, a command that holds a %: it runs from its file (the one-line form would expand it on the line). Status 0 and 3 as above, the
  //    file holds the command while the step runs (it is emptied once the step ran, and the folder goes with its holder), and the command is on
  //    no process's command line.
  if (shell === 'cmd') {
    const id = `e2e-${r.name}-step-file`
    const { t, sid, folder } = stepTab(r, id, stepWaits(shell, MARK, 25, true))
    try {
      await until('the command to print', () => t.text().includes(`${MARK} 100%`), 90_000)
      const files = onHost(r.a, TOOLS.text([`${folder}\\post-connect.txt`]))
      expect(files.status, files.err).toBe(0)
      const fileText = TOOLS.readText(files.out).get(`${folder}\\post-connect.txt`) ?? ''
      readingsOf.file = { lines: fileText.split(/\r?\n/).length }
      expect(fileText, 'the command file holds the command while the step runs').toContain(MARK)
      expect(processesWith(MARK), 'the command is on no process command line').toEqual([])
    } finally {
      await closeTab(t, id)
    }
    await untilHost(`${id}'s holder to end`, () => processesWith(sid), (v) => v.length === 0)
    await untilHost(`${id}'s folder to go`, () => existsThere(r.a, folder), (v) => v === 'none')
    for (const [name, command, want] of [['ok', 'echo FILE-OK 100%', 0], ['fail', 'echo FILE-BEFORE 100%\ncmd /c exit 3', 3]] as const) {
      const fid = `e2e-${r.name}-step-file-${name}`
      const f = stepTab(r, fid, command)
      try {
        await until('the step to end', () => f.t.exit() !== undefined, 90_000)
        expect(f.t.exit(), f.t.text()).toBe(want)
      } finally {
        await closeTab(f.t, fid)
      }
      await untilHost(`${fid}'s holder to end`, () => processesWith(f.sid), (v) => v.length === 0)
    }
  }
  note(`${r.name}-step`, readingsOf)
  ran('E14', r.name)
}

/** E6: a partner terminal opens in the session's folder there, nothing typed into it. */
async function partnerOn(r: Round, shell: ShellId): Promise<void> {
  const folder = `${r.m.home}\\aicc-e2e-partner`
  const made = onHost(r.a, [`$null = [IO.Directory]::CreateDirectory(${psLiteral(folder)})`])
  expect(made.status, made.err).toBe(0)
  const id = `e2e-${r.name}-plain-partner`
  const { t, sid } = plainTab(r, id, undefined, folder)
  const ask = shell === 'cmd' ? 'echo P2:%CD%' : shell === 'git-bash' ? 'echo "P2:$(pwd -W)"' : "Write-Output ('P2:' + $PWD.Path)"
  const want = shell === 'git-bash' ? `P2:${folder.split('\\').join('/')}` : `P2:${folder}`
  try {
    await askUntil(t, ask, want, 'the partner\'s folder')
  } finally {
    await closeTab(t, id)
    onHost(r.a, [`[IO.Directory]::Delete(${psLiteral(folder)})`])
  }
  await untilHost('its holder to end', () => processesWith(sid), (v) => v.length === 0)
  ran('E6', r.name)
}

// ---------------------------------------------------------------- the machine's copy of the limits (PARI42 PR 8)

/** A made-up copy of the limits in the account's profile, read there both ways (the installed helper's field mode, which is
 *  an older holder's path, and the holder's limits read over a tab's connection) and followed to what the strip draws. The
 *  account's own `.claude.json` is never read or written here. */
async function limitsCopyOn(r: Round): Promise<void> {
  const m: RemoteMachineRecord = { ...r.m, claudePath: fakeCli, check: { at: Date.now(), ok: true } }
  const file = 'aicc-e2e-limits.json'
  const uuid = '00000000-0000-4000-8000-000000000001'
  const fetched = Date.now() - 60_000
  const doc = JSON.stringify({ oauthAccount: { accountUuid: uuid, emailAddress: 'e2e@example.com' }, cachedUsageUtilization: { fetchedAtMs: fetched, accountUuid: uuid, utilization: { limits: [{ group: 'weekly', kind: 'weekly_scoped', percent: 10, resets_at: '2030-03-17T17:46:40Z', severity: 'normal', scope: { model: { display_name: 'E2E' } } }] } } })
  const copy = { at: fetched, accountUuid: uuid, limits: [{ group: 'weekly', kind: 'weekly_scoped', percent: 10, resetsAt: '2030-03-17T17:46:40Z', severity: 'normal', model: 'E2E' }], extra: null }
  const account = { uuid, email: 'e2e@example.com' }
  const actions = hostActions({ os: 'Windows' } as Parameters<typeof hostActions>[0])
  const put = onHost(r.a, [actions.putFile(`${m.home}\\${file}`, '', doc).command])
  expect(put.out.toString('utf8'), put.err).toContain('PUT-OK')
  const id = `e2e-${r.name}-limits`
  try {
    // The installed helper's field mode, by the app's own read (the version here is the build's, so it is named as 0.5.0).
    const older = await readLimitsCopyOnHost({ runner, machine: { ...m, helper: { ...m.helper, version: '0.5.0' } }, installId: r.machines.installId(), log }, file, id)
    note(`${r.name}-limits-field`, older?.report ?? null)
    expect([older?.report.copy, older?.report.account], logs.slice(-5).join('\n')).toEqual([copy, account])
    // The holder's limits read, over a tab's own connection.
    const via: typeof claudeRemoteLaunch = { ...claudeRemoteLaunch, limitsCopyFile: () => file }
    const route = helperRoute(routeOf(m, r.a, { shellOnly: false, persistent: false }))
    const plan = remoteLaunchOf(via, m, { model: 'e2e-model' }, null, () => true, remoteSessionId(id), 200, 30, true)
    inUse = 1
    const t = watch(new RemoteHelperPty({ appPtyId: id, machine: m, installId: r.machines.installId(), runner, spec: plan.spec, plan, signals, log, kind: route.kind, ...(route.anchored ? { anchored: true } : {}) }))
    try {
      await until('the copy of the limits', () => got.limits.some((l) => l.id === id))
      const sent = got.limits.find((l) => l.id === id)!.report
      note(`${r.name}-limits-read`, sent)
      expect([sent.copy, sent.account]).toEqual([copy, account])
      // Followed to what the strip draws: the made-up window by its name, with the time it was read; its reset, further ahead
      // than a week, is left out.
      const drawn = await drawnFromLimits(id, sent, account.email)
      note(`${r.name}-limits-drawn`, drawn)
      expect(drawn.usageBuckets).toEqual([expect.objectContaining({ key: 'weekly_scoped:E2E', label: 'E2E', percent: 10, resetsAt: '', readingAt: expect.any(Number) })])
    } finally {
      await closeTab(t, id)
    }
    await untilHost(`${id}'s holder to end`, () => processesWith(plan.helper.sid), (v) => v.length === 0)
    await untilHost(`${id}'s folder to go`, () => existsThere(r.a, plan.helper.folder), (v) => v === 'none')
  } finally {
    onHost(r.a, [actions.removeFromHome(file)])
  }
}

// ---------------------------------------------------------------- the machine renews its own limits (PARI42 PR 9, scope 5.11)

/** A command-file install there: a stand-in claude.cmd answers the one usage run (a made-up sign-in of the run's own; the copy it
 *  renews is a file of the run's own in the profile, past its window's reset, so the app asks for the run by its own rule) and runs
 *  the fake CLI for every other call. A run that hangs is ended with the session, with what it started. No real sign-in and no
 *  usage address. */
async function readingOn(r: Round): Promise<void> {
  const dir = `${r.m.home}\\aicc-e2e-usage`
  const file = 'aicc-e2e-reading.json'
  const copyPath = `${r.m.home}\\${file}`
  const uuid = '00000000-0000-4000-8000-000000000002'
  const token = `made-up-${newNonce()}`
  const actions = hostActions({ os: 'Windows' } as Parameters<typeof hostActions>[0])
  const copyText = (fetched: number | '__MS__', percent: number, resetsAt: string) => JSON.stringify({
    oauthAccount: { accountUuid: uuid, emailAddress: 'e2e@example.com' },
    cachedUsageUtilization: { fetchedAtMs: fetched, accountUuid: uuid, utilization: { limits: [{ group: 'session', kind: 'session', percent, resets_at: resetsAt, severity: 'normal' }] } },
  })
  const cmdFile = [
    '@echo off',
    'if "%~1"=="-p" if "%~2"=="/usage" goto usage',
    `"${fakeCli}" %*`,
    'exit /b %errorlevel%',
    ':usage',
    'echo %*>>"%~dp0args.txt"',
    'powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0usage.ps1"',
    'exit /b %errorlevel%',
    '',
  ].join('\r\n')
  const script = [
    '$d = Split-Path -Parent $MyInvocation.MyCommand.Path',
    "$tok = [IO.File]::ReadAllText([IO.Path]::Combine($d, 'signin.txt')).Trim()",
    "[IO.File]::AppendAllText([IO.Path]::Combine($d, 'runs.txt'), $tok + [Environment]::NewLine)",
    "if ([IO.File]::Exists([IO.Path]::Combine($d, 'hang.txt'))) {",
    "  $p = Start-Process -PassThru -NoNewWindow -FilePath ping.exe -ArgumentList '-n','300','127.0.0.1'",
    "  [IO.File]::WriteAllText([IO.Path]::Combine($d, 'child.txt'), [string]$p.Id)",
    '  $p.WaitForExit()',
    '}',
    '$ms = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()',
    `$copy = ${psLiteral(copyText('__MS__', 5, '2030-03-17T17:46:40Z'))}.Replace('"__MS__"', [string]$ms)`,
    `[IO.File]::WriteAllText(${psLiteral(copyPath)}, $copy)`,
    '',
  ].join('\r\n')
  const put = (p: string, text: string) => {
    const made = onHost(r.a, [actions.putFile(p, '', text).command])
    expect(made.out.toString('utf8'), made.err).toContain('PUT-OK')
  }
  const lines = (name: string): string[] => {
    const read = onHost(r.a, [`$t = ''; try { $t = [IO.File]::ReadAllText(${psLiteral(`${dir}\\${name}`)}) } catch { }; [Console]::Out.Write($t)`])
    return read.out.toString('utf8').split(/\r?\n/).filter((l) => l !== '')
  }
  const alive = (pid: number): string => onHost(r.a, [`if (Get-Process -Id ${pid} -ErrorAction SilentlyContinue) { [Console]::Out.Write('alive') } else { [Console]::Out.Write('gone') }`]).out.toString('utf8')
  const made = onHost(r.a, [`$null = [IO.Directory]::CreateDirectory(${psLiteral(dir)})`])
  expect(made.status, made.err).toBe(0)
  const m: RemoteMachineRecord = { ...r.m, claudePath: `${dir}\\claude.cmd`, check: { at: Date.now(), ok: true } }
  const via: typeof claudeRemoteLaunch = { ...claudeRemoteLaunch, limitsCopyFile: () => file }
  /** The tab that is open, closed in the finally whatever failed: a holder left there would make the checks after this one red for
   *  what they are not. */
  const left: { tab?: { id: string; t: Tab } } = {}
  const openTab = async (id: string) => {
    put(copyPath, copyText(Date.now() - 3_600_000, 80, new Date(Date.now() - 1_800_000).toISOString()))
    // The clocks are kept by machine and folder; a new tab of the run starts them afresh, with no wait after a reset.
    _resetMachineLimitsForTest({ random: () => 0 })
    const route = helperRoute(routeOf(m, r.a, { shellOnly: false, persistent: false }))
    const plan = remoteLaunchOf(via, m, { model: 'e2e-model' }, null, () => true, remoteSessionId(id), 200, 30, true)
    expect(plan.spec.reading?.line).toContain('/usage')
    inUse = 1
    const t = watch(new RemoteHelperPty({ appPtyId: id, machine: m, installId: r.machines.installId(), runner, spec: plan.spec, plan, signals, log, kind: route.kind, ...(route.anchored ? { anchored: true } : {}) }))
    left.tab = { id, t }
    await until(`${id}: the copy of the limits`, () => got.limits.some((l) => l.id === id))
    // The session's status says its version, as Claude Code's does: a status always names its model too, and one with nothing to
    // show is not read at all.
    post(r, sessionFiles(r, plan.helper.folder).status, { version: '2.1.332', model: { id: 'e2e-model-1', display_name: 'E2E Model 1' } })
    return { plan, t }
  }
  const shut = async (o: Awaited<ReturnType<typeof openTab>>, id: string) => {
    await closeTab(o.t, id)
    delete left.tab
    await untilHost(`${id}'s holder to end`, () => processesWith(o.plan.helper.sid), (v) => v.length === 0)
  }
  try {
    put(`${dir}\\claude.cmd`, cmdFile)
    put(`${dir}\\usage.ps1`, script)
    put(`${dir}\\signin.txt`, token)
    const id = `e2e-${r.name}-reading`
    const one = await openTab(id)
    await untilHost('the run', () => lines('runs.txt'), (v) => v.length === 1, 150_000)
    await until('the renewed figure', () => got.limits.some((l) => l.id === id && l.report.copy?.limits[0]?.percent === 5), 60_000)
    expect(lines('runs.txt')).toEqual([token])
    expect(lines('args.txt')[0]).toContain('/usage')
    // The holder quotes every argument of a command file's line: the empty value is there as `""`, after its flag.
    expect(lines('args.txt')[0]).toContain('"--setting-sources" ""')
    await shut(one, id)
    note(`${r.name}-reading`, { args: lines('args.txt')[0] })

    put(`${dir}\\hang.txt`, '1')
    const id2 = `e2e-${r.name}-reading-hang`
    const hung = await openTab(id2)
    const childLines = await untilHost('the hanging run and its child', () => lines('child.txt'), (v) => v.length === 1, 150_000)
    const child = Number(childLines[0])
    expect(Number.isInteger(child) && child > 4).toBe(true)
    expect(alive(child)).toBe('alive')
    await shut(hung, id2)
    await untilHost('the run\'s child to end with the session', () => alive(child), (v) => v === 'gone')
  } finally {
    if (left.tab) {
      // Its own fault is caught: the one above is the one to see.
      try { await closeTab(left.tab.t, left.tab.id) } catch { /* the files go all the same */ }
    }
    inUse = 0
    _resetMachineLimitsForTest()
    onHost(r.a, [`if ([IO.Directory]::Exists(${psLiteral(dir)})) { [IO.Directory]::Delete(${psLiteral(dir)}, $true) }`, actions.removeFromHome(file)])
  }
}

// ---------------------------------------------------------------- E8, E11 and a project folder (lane L7 part 2b's fix round)

type StatusLine = Parameters<RemoteSignalDeps['status']>[1]
type HookEvent = Parameters<RemoteSignalDeps['event']>[1]
/** What reached the app's side, by tab, as the device check keeps it. */
const got = { status: [] as Array<{ id: string; line: StatusLine }>, events: [] as Array<{ id: string; e: HookEvent }>, served: [] as Array<{ id: string; provider: string }>, limits: [] as Array<{ id: string; report: HelperLimitsReport }> }
/** The app's side of a tab, with no Electron: a status strip and a hook sink
 *  that keep what they are given, and a tool host that answers each call
 *  with the tab and provider its stream was served for and the word sent. */
const signals: RemoteSignalDeps = {
  toolsServed: () => true,
  status: (id, line) => { got.status.push({ id, line }) },
  limits: (id, report) => { got.limits.push({ id, report }) },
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
  ended: () => {},
}
const statusOf = (id: string) => got.status.filter((s) => s.id === id).map((s) => s.line)
const eventsOf = (id: string) => got.events.filter((x) => x.id === id).map((x) => x.e)

/** Lane L7 part 2b's second fix round (E8's tool call, the recheck's
 *  BLOCKER 0): what each connection the app's side opened to a holder was
 *  offered and acked, and what it was sent and when (ms since the epoch),
 *  by the holder's session. A reading only: the connection is the app's
 *  own, these listeners added beside the app's, nothing else changed. */
const conns = new Map<string, Array<{ at: number; caps: string[]; acked: { mcp: boolean; hooks: boolean; status: boolean }; seen: Array<[number, string]> }>>()
const openConnection = HolderConnection.open.bind(HolderConnection)
HolderConnection.open = async (opts) => {
  const conn = await openConnection(opts)
  const one = { at: Date.now(), caps: [...conn.hello.caps], acked: { mcp: conn.mcp, hooks: conn.hooks, status: conn.status }, seen: [] as Array<[number, string]> }
  conns.set(opts.record.session, [...(conns.get(opts.record.session) ?? []), one])
  const mark = (what: string): void => { if (one.seen.length < 100) one.seen.push([Date.now(), what]) }
  conn.on('mcpOpen', (s) => mark(`mcp.open ${s}`))
  conn.on('mcp', (s) => mark(`mcp ${s}`))
  conn.on('mcpClose', (s) => mark(`mcp.close ${s}`))
  conn.on('status', () => mark('status'))
  conn.on('event', (e) => mark(`event ${e.kind}`))
  conn.on('notice', (code, text) => mark(`notice ${code}: ${text}`))
  conn.on('close', () => mark('close'))
  return conn
}

/** Git for Windows' bash, which Claude Code on Windows runs its status line
 *  and hook commands with (plan step L6.3). */
const GIT_BASH = `${PROGRAM_FILES}\\Git\\bin\\bash.exe`

/** The required names of plan C11: each a program started there sees. */
const C11_NAMES = ['SystemRoot', 'windir', 'SystemDrive', 'ComSpec', 'PATHEXT', 'Path', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'ProgramData', 'ALLUSERSPROFILE', 'ProgramFiles', 'CommonProgramFiles', 'USERNAME', 'PROCESSOR_ARCHITECTURE', 'NUMBER_OF_PROCESSORS', 'OS']

/** A tab's own session files there, read as its account. */
function sessionFiles(r: Round, folder: string): { status: string; hook: (kind: string) => string; hooks: Record<string, string[]>; conductor: { command: string; args: string[] } } {
  const files = [`${folder}\\settings.json`, `${folder}\\mcp.json`]
  const read = onHost(r.a, TOOLS.text(files))
  expect(read.status, read.err).toBe(0)
  const text = TOOLS.readText(read.out)
  const settings = JSON.parse(text.get(files[0]) ?? 'null') as { statusLine: { command: string }; hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>> }
  const mcp = JSON.parse(text.get(files[1]) ?? 'null') as { mcpServers: { conductor: { command: string; args: string[] } } }
  const hooks = Object.fromEntries(Object.entries(settings.hooks).map(([k, v]) => [k, v.flatMap((e) => e.hooks.map((h) => h.command))]))
  return { status: settings.statusLine.command, hook: (kind) => settings.hooks[kind].at(-1)!.hooks[0].command, hooks, conductor: mcp.mcpServers.conductor }
}

/** A status line or hook command run there as Claude Code on Windows runs
 *  it (Git for Windows' bash, `-c`), the JSON on its standard input. Each
 *  mode exits 0 and prints nothing, whatever happens. */
function post(r: Round, command: string, payload: object): void {
  const ran = onHost(r.a, TOOLS.runWith(GIT_BASH, ['-c', command], JSON.stringify(payload), 30_000))
  expect(ran.status, ran.err).toBe(0)
  const res = TOOLS.readRunWith(ran.out)
  expect([res.code, res.out], `${command}: ${res.err}`).toEqual([0, ''])
}

/** E8: parity with the fake CLI (plan section 5): a status line field, one
 *  hook event, one tool call, each reaching this side once as the tab's,
 *  and the environment names the program sees (C11). */
async function parityOn(r: Round): Promise<void> {
  const m: RemoteMachineRecord = { ...r.m, claudePath: fakeCli, check: { at: Date.now(), ok: true } }
  const id = `e2e-${r.name}-parity`
  const route = helperRoute(routeOf(m, r.a, { shellOnly: false, persistent: false }))
  const made = remoteLaunchOf(claudeRemoteLaunch, m, { model: 'e2e-model' }, null, () => true, remoteSessionId(id), 200, 30, true)
  // Mutation runs only (the second fix round, the recheck's MINOR 5): a
  // keep-list fault in the provider's launch, the one the tab's signals are
  // routed by (its first launch, and the one asked again with the host's
  // reads): a kept status field cut, or the hook event's prompt kept; and a
  // launch that empties one of plan C11's names.
  type Launch = typeof made.first
  const keeps = (l: Launch): Launch => mutant('status-keep-cut', r.name)
    ? { ...l, statusKeep: l.statusKeep.filter((k) => k !== 'model.display_name') }
    : mutant('hook-keeps-prompt', r.name) ? { ...l, hookKeep: [...l.hookKeep, 'prompt'] } : l
  const plan = mutant('status-keep-cut', r.name) || mutant('hook-keeps-prompt', r.name)
    ? { ...made, first: keeps(made.first), via: { ...made.via, launch: (...a: Parameters<typeof made.via.launch>) => keeps(made.via.launch(...a)) } }
    : made
  const spec = mutant('c11-name-emptied', r.name) ? { ...plan.spec, env: { ...plan.spec.env, TEMP: '' } } : plan.spec
  inUse = 1
  const logsBefore = logs.length
  const t = watch(new RemoteHelperPty({ appPtyId: id, machine: m, installId: r.machines.installId(), runner, spec, plan, signals, log, kind: route.kind, ...(route.anchored ? { anchored: true } : {}) }))
  const seen: Record<string, unknown> = {}
  try {
    await until(`${id}'s banner`, () => t.text().includes('FAKE-CLI READY'))
    if (!fs.existsSync(GIT_BASH)) throw new Error(`${GIT_BASH} is not on this runner: Claude Code on Windows runs its status line and hook commands with it`)
    const cmd = sessionFiles(r, plan.helper.folder)
    seen.commands = { status: cmd.status, stop: cmd.hook('Stop'), conductor: cmd.conductor }
    // 2.1.3-beta.42 (PARI42 PR 6, D45): the plugin's tree in the session's own folder, made by the machine's `plugin` script from the
    // files the `files` exec wrote flat: each file's text as the app built it, each folder of the tree a real folder owned as the
    // session's own is (the script itself refuses one that is not private), the four flat names gone; and the CLI was started with
    // --plugin-dir on that folder (the fake CLI's own argument list). The tree goes with the folder.
    {
      // Each read is its own ssh call, none longer than cmd.exe takes (tests/live/plugin-proof.ts).
      const proof = pluginProofReads(TOOLS, plan.helper.folder)
      const { folders: treeFolders, files: treeFiles, flat } = proof
      const texts = new Map<string, string | null>()
      const kinds = new Map<string, 'file' | 'dir' | 'none'>()
      const owners = new Map<string, { readonly owner: string; readonly sddl: string }>()
      let accountSid = ''
      for (const part of proof.reads) {
        const read = onHost(r.a, part.body)
        expect(read.status, `${part.tool}: ${read.err}`).toBe(0)
        if (part.tool === 'account') accountSid = accountSidOf(read.out)
        for (const [k, v] of TOOLS.readText(read.out)) texts.set(k, v)
        for (const [k, v] of TOOLS.readExists(read.out)) kinds.set(k, v)
        for (const [k, v] of TOOLS.readOwnerAndAccess(read.out)) owners.set(k, v)
      }
      note(`${r.name}-plugin`, { folders: treeFolders.map((p) => [p, kinds.get(p)]), flat: flat.map((p) => [p, kinds.get(p)]), owners: Object.fromEntries(owners) })
      const built = pluginFlatFiles('text')
      for (const [i, [flatName]] of PLUGIN_TREE.entries()) expect(texts.get(treeFiles[i]), treeFiles[i]).toBe(built.find((f) => f.name === flatName)!.content)
      for (const p of treeFolders) { expect(kinds.get(p), p).toBe('dir'); expect(owners.get(p)?.owner, p).toBe(owners.get(proof.session)?.owner) }
      // Private as the script itself holds a folder of the tree to be (its two patterns over the list, the account's id taken as LA), not only owned as the session's folder is.
      expect(notPrivateFolders(accountSid, owners, treeFolders), 'each folder of the tree is private: no one else is let in').toEqual([])
      for (const p of treeFiles) expect(kinds.get(p), p).toBe('file')
      for (const p of flat) expect(kinds.get(p), `${p} was moved`).toBe('none')
      t.pty.write('argv\r')
      await until('the CLI\'s own argument list', () => /argv \d+: /.test(t.text()))
      const argvAsked = (/argv \d+: ([0-9a-f,]*)/.exec(t.text())?.[1] ?? '').split(',').map((h) => Buffer.from(h, 'hex').toString('utf8'))
      const planned = plan.first.args[plan.first.args.indexOf('--plugin-dir') + 1]
      expect(planned, 'the launch names the plugin folder').toBe(proof.plugin)
      expect(argvAsked[argvAsked.indexOf('--plugin-dir') + 1], 'the CLI was started with --plugin-dir on the session\'s own plugin folder').toBe(planned)
    }
    // Lane L7 part 2f: a helper whose path holds an apostrophe (the
    // apostrophe-profile round): the commands give the mark in double quotes,
    // the form Git Bash and PowerShell each read (helper-hook-commands.ts).
    if (m.home.includes("'")) {
      expect(cmd.status, 'the status line command gives the apostrophe in double quotes').toContain(`"'"`)
      expect(cmd.hook('Stop'), 'the hook command gives the apostrophe in double quotes').toContain(`"'"`)
    }
    // The `mark-bare` mutation: the commands with each apostrophe bare, as a
    // form that does not quote it would give it.
    if (mutant('mark-bare', r.name)) {
      const bare = (c: string): string => c.split(`"'"`).join("'")
      const { status, hook } = cmd
      Object.assign(cmd, { status: bare(status), hook: (k: string) => bare(hook(k)) })
    }
    // The status line: cut to the keep-list and mapped by the Claude package.
    const status = { session_id: 'not-this-tab', transcript_path: 'C:\\Users\\someone\\t.jsonl', cwd: 'C:\\Users\\someone', model: { id: 'e2e-model-1', display_name: 'E2E Model 1' }, context_window: { used_percentage: 11, context_window_size: 200000, current_usage: { input_tokens: 1000, output_tokens: 10 } }, cost: { total_cost_usd: 0.01 }, rate_limits: { five_hour: { used_percentage: 21, resets_at: 1_900_000_000 } }, not_kept: { secret: 'never kept' } }
    post(r, cmd.status, status)
    await until('the status line', () => statusOf(id).length === 1)
    expect(statusOf(id)[0]).toEqual({ model: 'E2E Model 1', modelId: 'e2e-model-1', contextUsedPercent: 11, contextWindowSize: 200000, inputTokens: 1000, outputTokens: 10, costUsd: 0.01, rateLimitCurrent: 21, rateLimitCurrentResets: '2030-03-17T17:46:40.000Z' })
    // A hook event: cut to the keep-list (no prompt), for the tab.
    post(r, cmd.hook('Stop'), { hook_event_name: 'Stop', session_id: 'not-this-tab', transcript_path: 'C:\\Users\\someone\\t.jsonl', prompt: 'never kept', stop_hook_active: false })
    await until('the hook event', () => eventsOf(id).length === 1)
    expect([eventsOf(id)[0].kind, eventsOf(id)[0].payload]).toEqual(['Stop', { hook_event_name: 'Stop', session_id: 'not-this-tab', transcript_path: 'C:\\Users\\someone\\t.jsonl' }])
    // 2.1.3-beta.43 (ADR-061): this tab's holder refuses the tool events port.
    seen.hookPort = await noHookPortOn(r, m, remoteSessionId(id))
    // The names the program sees (C11): each of the required set, set.
    // Read before the tool call, so a tool call that fails leaves them read.
    const names: Record<string, string> = {}
    for (const name of C11_NAMES) {
      t.pty.write(`env ${name}\r`)
      const set = new RegExp(`env ${name}=([^\\r\\n]*)`)
      await until(`the program's ${name}`, () => set.test(t.text()) || t.text().includes(`env ${name} unset`), 20_000)
      names[name] = set.exec(t.text())?.[1] ?? '(unset)'
    }
    seen.names = Object.fromEntries(Object.entries(names).map(([k, v]) => [k, k === 'Path' ? `${v.split(';').length} folders` : v]))
    expect(Object.entries(names).filter(([, v]) => v === '(unset)' || v === '').map(([k]) => k)).toEqual([])
    expect(names.PROCESSOR_ARCHITECTURE).toBe(LEG.arch)
    expect(names.USERPROFILE.toLowerCase()).toBe(m.home.toLowerCase())
    // A tool call: the tool server started there as Claude Code starts it
    // (the command and arguments of the session's mcp.json, no shell),
    // served as the tab's, its provider's.
    const call = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'e2e_echo', arguments: { word: 'first' } } })
    // E8's tool call (lane L7 part 2b's second fix round, the recheck's
    // BLOCKER 0). Run 47631026768's diagnosis, both legs: the tab's
    // connection acked mcp, and mcp.open, the call and mcp.close all reached
    // the app's side 1 to 2 ms after the exchange had ended, then its answer
    // found the stream gone (not-found). onHost's spawnSync held this
    // process, where the app's side runs, for the whole exchange; no relay's
    // fixed answer came, so the holder had not kept the stream away. The
    // exchange runs beside it now (onHostAsync), still waiting up to 40 s,
    // past the relay's HOLD (helper/src/relay.rs: 30 s, 4 s in the debug
    // build these legs run). What the tab's connections acked and were sent,
    // timed against the call, stays a reading.
    const startedAt = Date.now()
    const relay = await onHostAsync(r.a, TOOLS.exchange(cmd.conductor.command, cmd.conductor.args, call, '"id":1', 40_000))
    const endedAt = Date.now()
    seen.toolCall = {
      ms: endedAt - startedAt,
      conns: (conns.get(plan.helper.sid) ?? []).map((c) => ({ openedMsBeforeCall: startedAt - c.at, caps: c.caps, acked: c.acked, seen: c.seen.map(([at, what]) => `${at < startedAt ? 'before the call' : at <= endedAt ? `${at - startedAt} ms into the call` : `${at - endedAt} ms after the call ended`}: ${what}`) })),
      servedAfter: got.served.filter((s) => s.id === id),
    }
    expect(relay.status, relay.err).toBe(0)
    const x = TOOLS.readExchange(relay.out)
    seen.tool = x
    const answers = x.lines.flatMap((l) => { try { return [JSON.parse(l) as { id?: unknown; result?: { content?: Array<{ text?: string }> } }] } catch { return [] } }).filter((a) => a.id === 1)
    expect(answers.map((a) => a.result?.content?.[0]?.text), JSON.stringify(x)).toEqual([`served for ${id} as claude: first`])
    expect(got.served.filter((s) => s.id === id)).toEqual([{ id, provider: 'claude' }])
    // A tool server whose input ends exits 0.
    expect(x.code, x.err).toBe(0)
  } finally {
    // What the app's side logged for the tab, and the streams served for
    // it: the reading behind the tool call's outcome (runs 47617824338 and
    // 47619818077 had no answer to it).
    seen.served = got.served.filter((s) => s.id === id)
    seen.log = logs.slice(logsBefore).filter((l) => l.includes(id) || l.includes(plan.helper.sid))
    note(`${r.name}-parity`, seen)
    await closeTab(t, id)
  }
  await untilHost(`${id}'s holder to end`, () => processesWith(plan.helper.sid), (v) => v.length === 0)
  await untilHost(`${id}'s folder to go`, () => existsThere(r.a, plan.helper.folder), (v) => v === 'none')
  ran('E8', r.name)
}

/** A launch without `conpty`: the system console there (E11's control). */
function systemConsoleOf(spec: LaunchSpec): LaunchSpec {
  const { conpty, ...rest } = spec
  void conpty
  return rest
}

/** The fake CLI's flood lines a terminal of this side kept, counted. */
function keptLines(term: Terminal): number {
  const kept = new Set<string>()
  const b = term.buffer.active
  for (let i = 0; i < b.length; i++) {
    const m = /^line (\d{6})\s*$/.exec(b.getLine(i)?.translateToString(true) ?? '')
    if (m) kept.add(m[1])
  }
  return kept.size
}

/** The names of the processes in the tree of a tab's holder there (the pid
 *  its record in the store names), lower case, read as the administrator. */
function holderFamilyOf(r: Round, m: RemoteMachineRecord, sid: string): string[] {
  const recText = onHost(r.a, TOOLS.text([`${deviceOf(m).dev}\\store\\${sid}.json`]))
  expect(recText.status, recText.err).toBe(0)
  const rec = JSON.parse([...TOOLS.readText(recText.out).values()][0] ?? 'null') as { pid?: unknown } | null
  expect(Number.isInteger(rec?.pid) && Number(rec?.pid) > 0, JSON.stringify(rec)).toBe(true)
  const under = onHost(account('administrator'), TOOLS.tree(Number(rec!.pid)))
  expect(under.status, under.err).toBe(0)
  return TOOLS.readTree(under.out, Number(rec!.pid)).map((p) => p.name.toLowerCase())
}

/** 2.1.3-beta.43 (ADR-061): a holder on this machine was started without
 *  --hook-port, so over a second connection of the check's own it refuses
 *  hook.listen, and its process listens on no TCP port. */
async function noHookPortOn(r: Round, m: RemoteMachineRecord, sid: string): Promise<unknown> {
  const nonce = newNonce()
  const values = [nonce, m.did, r.machines.installId(), m.helper.folder, launchHash(m), sid]
  const opened = await openScriptStream(runner, { host: hosts.host, port: hosts.port, user: r.a.user }, 'bridge', values, nonce, 30_000, scriptHostOf(m))
  let answer: Record<string, unknown>
  try {
    const asked = await askHookListen(opened.stream)
    expect(asked.caps).toContain('hook-http')
    answer = asked.answer
    expect(answer).toMatchObject({ t: 'error', re: 2, code: 'bad-field' })
  } finally {
    opened.stream.destroy()
  }
  const recText = onHost(r.a, TOOLS.text([`${deviceOf(m).dev}\\store\\${sid}.json`]))
  expect(recText.status, recText.err).toBe(0)
  const rec = JSON.parse([...TOOLS.readText(recText.out).values()][0] ?? 'null') as { pid?: unknown } | null
  const pid = Number(rec?.pid)
  expect(Number.isInteger(pid) && pid > 0, JSON.stringify(rec)).toBe(true)
  // netstat prints one line for each TCP port and the process that holds it.
  // The count of all listening ones is the control: the listing was read.
  const read = onHost(account('administrator'), [
    '$all = @(netstat.exe -ano | Where-Object { $_ -match \'\\sLISTENING\\s\' })',
    `$own = @($all | Where-Object { $_ -match '\\sLISTENING\\s+${pid}\\s*$' })`,
    "[Console]::Out.WriteLine('AICC-LISTEN ' + $all.Count + ' ' + $own.Count)",
  ])
  expect(read.status, read.err).toBe(0)
  const counts = /AICC-LISTEN (\d+) (\d+)/.exec(read.out.toString('utf8'))
  expect(counts, read.out.toString('utf8')).not.toBeNull()
  expect(Number(counts![1])).toBeGreaterThan(0)
  expect(Number(counts![2])).toBe(0)
  return { code: answer.code, listening: Number(counts![2]) }
}

/** 2.1.3-beta.44 (capability `conversation`): the app's own list and read of a held session's conversation file on this
 *  machine. The holder is this check's own (no session files), its program the fake CLI, the naming event sent by the helper's
 *  hook mode there. A file that changes, is a link or is another user's is the Rust tests' (helper/tests/conversation.rs). */
async function conversationOn(r: Round): Promise<void> {
  const sid = remoteSessionId(`e2e-${r.name}-conversation`)
  const own = remoteHelperCommands(r.m, sid)
  const target = { host: hosts.host, port: hosts.port, user: r.a.user }
  const values = (n: string, ...rest: string[]): string[] => [n, r.m.did, r.machines.installId(), r.m.helper.folder, launchHash(r.m), sid, ...rest]
  const folder = `${r.m.home}\\aicc-e2e-conversation`
  const id = '00000000-0000-4000-8000-000000000044'
  const made = onHost(r.a, [`$null = [IO.Directory]::CreateDirectory(${psLiteral(folder)}); [IO.File]::WriteAllText(${psLiteral(`${folder}\\main.jsonl`)}, 'first')`])
  expect(made.status, made.err).toBe(0)
  const holdNonce = newNonce()
  const held = await runScript(runner, target, 'hold', values(holdNonce, holderLabel('e2e-conversation'), 'away'), { host: scriptHostOf(r.m) })
  const record = readRecord(JSON.parse(afterHashLine(held.stdout, holdNonce).split(/\r?\n/).find((l) => l.startsWith('{')) ?? 'null'), 'windows')
  expect(record, held.stderr).not.toBeNull()
  const nonce = newNonce()
  const opened = await openScriptStream(runner, target, 'bridge', values(nonce), nonce, 30_000, scriptHostOf(r.m))
  let conn: HolderConnection | undefined
  try {
    conn = await HolderConnection.open({ record: record!, os: 'windows', checkEndpointFolder: () => null, openStream: async () => opened.stream, helloTimeoutMs: 20_000, replyTimeoutMs: 60_000 })
    await conn.request({ t: 'term.launch', argv: [fakeCli], cwd: folder, env: { SystemRoot: SYSTEM_ROOT }, cols: 80, rows: 24, conversation: { named: ['transcript_path'] } })
    const event = JSON.stringify({ hook_event_name: 'SessionStart', session_id: id, cwd: folder, transcript_path: `${folder}\\main.jsonl` })
    const sent = onHost(r.a, TOOLS.runWith(own.helperPath, ['hook', '--store', own.store, '--session', sid], event, 30_000))
    expect([sent.status, TOOLS.readRunWith(sent.out).code], sent.err).toEqual([0, 0])
    let listing = await conn.listConversation()
    for (const until = Date.now() + 20_000; listing.entries.length === 0 && Date.now() < until; listing = await conn.listConversation()) await new Promise((res) => setTimeout(res, 200))
    note(`${r.name}-conversation`, listing)
    expect(listing.entries.map((e) => [e.kind, e.size, e.id])).toEqual([['conversation', 5, id]])
    const got = await conn.readConversation({ gen: listing.gen, n: listing.entries[0].n, from: 0, max: 1024 })
    expect([got.bytes.toString('utf8'), got.size]).toEqual(['first', 5])
    await conn.request({ t: 'term.end' })
  } finally {
    conn?.close()
    opened.stream.destroy()
    onHost(r.a, [`$d = ${psLiteral(folder)}; if ([IO.Directory]::Exists($d)) { [IO.Directory]::Delete($d, $true) }`])
  }
  await untilHost(`${sid}'s holder to end`, () => processesWith(sid), (v) => v.length === 0)
}

/** E11: the scrollback reading (plan C6): the fake CLI's flood of 200 lines
 *  in one write, under the bundled console (the launch as the app makes it,
 *  OpenConsole there) and under the system console (the same launch without
 *  `conpty`), each kept by a terminal of this side with a scrollback. */
async function scrollbackOn(r: Round): Promise<void> {
  const reading: Record<string, unknown> = {}
  for (const kind of ['bundled', 'system'] as const) {
    const m: RemoteMachineRecord = { ...r.m, claudePath: fakeCli, check: { at: Date.now(), ok: true } }
    const id = `e2e-${r.name}-scroll-${kind}`
    const route = helperRoute(routeOf(m, r.a, { shellOnly: false, persistent: false }))
    const plan = remoteLaunchOf(claudeRemoteLaunch, m, { model: 'e2e-model' }, null, () => true, remoteSessionId(id), 200, 30, true)
    expect(plan.spec.conpty, 'a Windows launch asks for the bundled console').toBe('bundled')
    const asSystem = kind === 'system' || mutant('bundled-as-system', r.name)
    const spec = asSystem ? systemConsoleOf(plan.spec) : plan.spec
    const term = new Terminal({ cols: 200, rows: 30, scrollback: 10_000, allowProposedApi: true })
    inUse = 1
    const before = logs.length
    const t = watch(new RemoteHelperPty({ appPtyId: id, machine: m, installId: r.machines.installId(), runner, spec, plan, log, kind: route.kind, ...(route.anchored ? { anchored: true } : {}) }))
    t.pty.onData((d) => term.write(d))
    try {
      await until(`${id}'s banner`, () => t.text().includes('FAKE-CLI READY'))
      // Which console runs there: OpenConsole under the tab's own holder, by
      // the bundled one only. Read in the holder's tree (its record's pid),
      // never machine-wide: in run 47617824338 a machine-wide count found an
      // OpenConsole under the bundled-as-system fault too.
      const family = holderFamilyOf(r, m, plan.helper.sid)
      const openConsole = family.filter((n) => n === 'openconsole.exe').length
      t.pty.write('flood 200\r')
      await until('the flood to end', () => t.text().includes('flood done'), 60_000)
      await new Promise((res) => setTimeout(res, 1500))
      await new Promise<void>((res) => term.write('', res))
      reading[kind] = { kept: keptLines(term), openConsole, family, fellBack: logs.slice(before).filter((l) => l.includes('cannot be used')) }
      if (kind === 'bundled') {
        expect(openConsole, 'OpenConsole runs there under the bundled console').toBeGreaterThan(0)
        expect(logs.slice(before).filter((l) => l.includes('cannot be used'))).toEqual([])
        expect(keptLines(term), 'the bundled console passes every scrolled line through').toBe(200)
      }
    } finally {
      await closeTab(t, id)
    }
    await untilHost(`${id}'s holder to end`, () => processesWith(plan.helper.sid), (v) => v.length === 0)
  }
  note(`${r.name}-scrollback`, reading)
  ran('E11', r.name)
}

/** A tab on the fake CLI started in project folder `folder` there, whose
 *  `.claude\settings.json` names a Stop hook of its own: the folder the
 *  program runs in, whether that hook is in the session's settings, and the
 *  lines the tab logged for a host file it did not read. */
async function projectTab(r: Round, name: string, folder: string): Promise<{ cwd: boolean; read: boolean; skipped: string[] }> {
  const hook = `echo aicc-e2e-${name}-hook`
  const settings = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: hook }] }] } })
  const made = onHost(r.a, [`$null = [IO.Directory]::CreateDirectory(${psLiteral(`${folder}\\.claude`)}); [IO.File]::WriteAllText(${psLiteral(`${folder}\\.claude\\settings.json`)}, ${psLiteral(settings)})`])
  expect(made.status, made.err).toBe(0)
  const m: RemoteMachineRecord = { ...r.m, claudePath: fakeCli, check: { at: Date.now(), ok: true } }
  const id = `e2e-${r.name}-${name}`
  const route = helperRoute(routeOf(m, r.a, { shellOnly: false, persistent: false, remotePath: folder }))
  const plan = remoteLaunchOf(claudeRemoteLaunch, m, { model: 'e2e-model', ssh: { host: hosts.host, port: hosts.port, username: r.a.user, remotePath: folder } as SSHOptions }, null, () => true, remoteSessionId(id), 200, 30, true)
  const before = logs.length
  inUse = 1
  const t = watch(new RemoteHelperPty({ appPtyId: id, machine: m, installId: r.machines.installId(), runner, spec: plan.spec, plan, log, kind: route.kind, ...(route.anchored ? { anchored: true } : {}) }))
  try {
    await until(`${id}'s banner`, () => t.text().includes('FAKE-CLI READY'))
    t.pty.write('pwd\r')
    await until('its folder', () => /cwd: /.test(t.text()))
    const cwd = t.text().toLowerCase().includes(`cwd: ${folder}`.toLowerCase())
    const cmd = sessionFiles(r, plan.helper.folder)
    const skipped = logs.slice(before).filter((l) => l.includes('was not read'))
    return { cwd, read: (cmd.hooks.Stop ?? []).includes(hook), skipped }
  } finally {
    await closeTab(t, id)
    onHost(r.a, [`$d = ${psLiteral(folder)}; if ([IO.Directory]::Exists($d)) { [IO.Directory]::Delete($d, $true) }`])
    await untilHost(`${id}'s holder to end`, () => processesWith(plan.helper.sid), (v) => v.length === 0)
  }
}

/** The host reads' cwd path end to end (lane L8 part 1's hand-off, NIT 1):
 *  a project in the profile folder, which only the account, SYSTEM and the
 *  Administrators group can write, is read. A project made under the drive
 *  root inherits that root's entries; lane L8 part 1 expects Authenticated
 *  Users' Modify among them, so a skip as `mode` (AiccOw, the port of the
 *  POSIX ownership rule). That one is a reading: it is recorded as found,
 *  and only a silent drop (not read, and no line naming why) fails. */
async function projectsOn(r: Round): Promise<void> {
  const inProfile = await projectTab(r, 'proj-profile', `${r.m.home}\\aicc-e2e-proj`)
  const drive = `${SYSTEM_ROOT.slice(0, 2)}\\aicc-e2e-root-${Date.now().toString(36)}`
  const atRoot = await projectTab(r, 'proj-root', drive)
  note(`${r.name}-projects`, { inProfile, atRoot, driveRootFolder: drive })
  expect([inProfile.cwd, inProfile.read], JSON.stringify(inProfile)).toEqual([true, true])
  expect(atRoot.cwd, JSON.stringify(atRoot)).toBe(true)
  expect(atRoot.read || atRoot.skipped.some((l) => l.includes('.claude/settings.json')), JSON.stringify(atRoot)).toBe(true)
}

/** A PowerShell single-quoted literal. */
const psLiteral = (s: string): string => `'${s.split("'").join("''")}'`

beforeAll(async () => {
  if (process.platform !== 'win32') throw new Error('this check runs on a Windows runner only: its host is the runner itself')
  note('node', { version: process.version, arch: process.arch, round: X64_NODE_ROUND ? 'x64-node' : 'native' })
  if (X64_NODE_ROUND && (LEG.id !== 'windows-arm64' || process.arch !== 'x64')) throw new Error(`the x64 Node round runs on the windows-arm64 leg under x64 Node only (here: ${LEG.id}, ${process.arch})`)
  hosts = JSON.parse(fs.readFileSync(need('REMOTE_HELPER_HOSTS'), 'utf8')) as HostsFile
  const never = checkTarget(String(hosts.host), { file: hosts, env: process.env.REMOTE_HELPER_NEVER, githubActions: process.env.GITHUB_ACTIONS, runnerEnvironment: process.env.RUNNER_ENVIRONMENT })
  note('never-hosts', never.why === 'list' ? `${never.list.length} refused` : 'none needed: a GitHub-hosted runner checking its own sshd')
  if (hosts.host !== '127.0.0.1') throw new Error('this check runs against the CI job\'s own sshd on 127.0.0.1 only')
  if (!LEG.row) return
  // The bundle a Windows row carries (plan C6, step L3.1; ./windows-bundle.ts),
  // removed after the file's tests (the teardown this hook returns), or at
  // once when the hook fails.
  const bundle = await makeWindowsBundle(LEG.id, LEG.row, need('REMOTE_HELPER_BIN'))
  const dropBundle = bundle.drop
  try {
    helper = bundle.helper
    note('bundle', { version: helper.version, sha256: helper.sha256, folder: helper.folder, extras: helper.extras?.map((x) => ({ path: x.path, sha256: x.sha256 })), consoleVersion: bundle.consoleVersion })
    fakeCli = path.win32.join(need('REMOTE_HELPER_FAKE_CLI_DIR'), 'claude.exe')
    shellAsFound = readDefaultShell()
    note('default-shell-as-found', shellAsFound)
    configAsFound = fs.existsSync(SSH_CONFIG) ? fs.readFileSync(SSH_CONFIG) : null
  } catch (e) {
    dropBundle()
    throw e
  }
  return dropBundle
})

afterAll(() => {
  // The machine as it was: its DefaultShell and this account's ssh config.
  if (shellAsFound !== undefined) setDefaultShell(shellAsFound)
  if (configAsFound) fs.writeFileSync(SSH_CONFIG, configAsFound)
  else if (fs.existsSync(SSH_CONFIG)) fs.rmSync(SSH_CONFIG)
  note('logs', logs)
  if (OUT) {
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, X64_NODE_ROUND ? 'windows-host-readings-x64-node.json' : 'windows-host-readings.json'), JSON.stringify(readings, null, 2))
  }
})

/** 2.1.3-beta.42 (ADR-068, #846): the user's own Codex settings of the machine reach an account's folder there through the
 *  app's reads and account scripts, on a stand-in Codex home of the run's own (never the account's ~/.codex): written only
 *  over the file that was read. */
async function codexSettingsOn(r: Round): Promise<void> {
  const tag = newNonce().slice(0, 8)
  const id = `acct-${tag}${newNonce().slice(0, 8)}`
  const home = `.aicc-e2e-${tag}`
  const ctx = { runner, installId: r.machines.installId(), log }
  const via = { ...CODEX_REMOTE_ACCOUNTS, links: { ...CODEX_REMOTE_ACCOUNTS.links, home }, profiles: async () => [{ id, name: 'E2E Codex' }] }
  const folder = accountFolder(r.m, id)
  const standIn = `${r.m.home}\\${home}`
  const theirs = `${standIn}\\config.toml`
  const mine = `${folder}\\config.toml`
  const put = (file: string, text: string): void => {
    const done = onHost(r.a, [`[IO.File]::WriteAllBytes(${psLiteral(file)}, [Convert]::FromBase64String('${Buffer.from(text).toString('base64')}'))`])
    expect(done.status, done.err).toBe(0)
  }
  const sha = (text: string): string => createHash('sha256').update(text).digest('hex')
  const shaThere = (file: string): string | undefined => {
    const got = onHost(r.a, TOOLS.sha256([file]))
    expect(got.status, got.err).toBe(0)
    return TOOLS.readSha256(got.out).get(file)
  }
  const plan = { via, options: { cwd: r.m.home }, reads: [userSettingsReadOf(via)!, accountSettingsReadOf(via, r.m, folder)!] } as unknown as RemoteLaunchPlan
  const compose = async () => {
    const got = await readHostForStart({ runner, machine: r.m, installId: r.machines.installId(), log }, plan, remoteSessionId(`e2e-cx-${tag}`))
    return accountSettingsMergeOf(via, r.m, id, got.files, [])!
  }
  const textOf = (m: Awaited<ReturnType<typeof compose>>): string => {
    if ('refused' in m.merge || m.merge.text === null) throw new Error(`nothing was composed: ${JSON.stringify('refused' in m.merge ? m.merge.words : 'no change')}`)
    return m.merge.text
  }
  const write = (text: string, held: string) => prepareAccountFolder(ctx, r.m, via, id, 'refresh', text, held)
  try {
    const made = await prepareAccountFolder(ctx, r.m, via, id, 'make', 'keep')
    expect(made, JSON.stringify(made)).toMatchObject({ ok: true })
    put(theirs, 'model = "e2e-model"\n')
    // No file of the account's: held is `-`, and the merge goes in.
    const first = await compose()
    expect(first.held).toBe('-')
    expect(textOf(first)).toContain('model = "e2e-model"')
    expect(await write(textOf(first), first.held)).not.toHaveProperty('settingsChanged')
    expect(shaThere(mine)).toBe(sha(textOf(first)))
    // `-` again is refused now that the file is there.
    expect(await write('x = 1\n', '-')).toMatchObject({ ok: true, settingsChanged: true })
    expect(shaThere(mine)).toBe(sha(textOf(first)))
    // The account's own value wins, written over the bytes read; a file changed after the read is left as it is.
    put(mine, 'model = "own"\n')
    put(theirs, 'model = "e2e-model"\nhide_agent_reasoning = true\n')
    const second = await compose()
    expect(second.held).toBe(sha('model = "own"\n'))
    put(mine, 'model = "changed"\n')
    expect(await write(textOf(second), second.held)).toMatchObject({ ok: true, settingsChanged: true })
    expect(shaThere(mine)).toBe(sha('model = "changed"\n'))
    const third = await compose()
    expect(await write(textOf(third), third.held)).not.toHaveProperty('settingsChanged')
    expect(shaThere(mine)).toBe(sha(textOf(third)))
    expect(textOf(third)).toContain('model = "changed"')
    expect(textOf(third)).toContain('hide_agent_reasoning = true')
  } finally {
    await signOutOnMachine(ctx, r.m, via, { profileId: id }).catch(() => undefined)
    onHost(r.a, [`if ([IO.Directory]::Exists(${psLiteral(standIn)})) { [IO.Directory]::Delete(${psLiteral(standIn)}, $true) }`])
  }
}

/** LEFT44 (c): a Codex tab's start puts the app's skills, with their mark, in the skills folder its CLI lists them from, and a
 *  start with the switches off takes them away. A folder of the run's own stands for the CLI's (never the account's ~/.codex). */
async function codexSkillsOn(r: Round): Promise<void> {
  const home = `.aicc-e2e-skills-${newNonce().slice(0, 8)}`
  const standIn = `${r.m.home}\\${home}`
  const m: RemoteMachineRecord = { ...r.m, codex: { path: fakeCli, version: '0.157.1' }, check: { at: Date.now(), ok: true } }
  const via: typeof codexRemoteLaunch = { ...codexRemoteLaunch, launch: (...a) => { const l = codexRemoteLaunch.launch(...a); return l.homeSkills ? { ...l, homeSkills: { ...l.homeSkills, home } } : l } }
  const names = PLUGIN_SKILLS.map(([, name]) => name)
  const skill = (name: string): string => `${standIn}\\skills\\${name}`
  const start = async (id: string, tools: boolean, read: () => void): Promise<void> => {
    const plan = remoteLaunchOf(via, m, { provider: 'codex', codexOptions: { model: 'e2e-model', permissionsPreset: 'standard' } }, null, () => true, remoteSessionId(id), 200, 30, tools, false, tools ? {} : { skillsOff: names })
    const route = helperRoute(routeOf(m, r.a, { shellOnly: false, persistent: false }))
    inUse = 1
    const t = watch(new RemoteHelperPty({ appPtyId: id, machine: m, installId: r.machines.installId(), runner, spec: plan.spec, plan, signals, log, kind: route.kind, ...(route.anchored ? { anchored: true } : {}) }))
    try {
      await until(`${id}'s banner`, () => t.text().includes('FAKE-CLI READY'))
      read()
    } finally {
      await closeTab(t, id)
    }
    await untilHost(`${id}'s holder to end`, () => processesWith(plan.helper.sid), (v) => v.length === 0)
  }
  try {
    await start(`e2e-${r.name}-skills`, true, () => {
      for (const name of names) expect([existsThere(r.a, `${skill(name)}\\SKILL.md`), existsThere(r.a, `${skill(name)}\\${STAGED_SKILL_MARK}`)], name).toEqual(['file', 'file'])
    })
    await start(`e2e-${r.name}-skills-off`, false, () => {
      for (const name of names) expect(existsThere(r.a, skill(name)), name).toBe('none')
    })
  } finally {
    onHost(r.a, [`if ([IO.Directory]::Exists(${psLiteral(standIn)})) { [IO.Directory]::Delete(${psLiteral(standIn)}, $true) }`])
  }
}

describe('a Windows machine as a host (plan 2.1.3-beta.30, section 5)', () => {
  it('1. is the leg\'s Windows system: each account with a key signs in by it, and the host answers the leg\'s architecture', () => {
    const seen: Record<string, unknown> = {}
    for (const a of hosts.accounts) {
      if (a.keyPlace === 'none yet' && !mustSignIn(a.role)) { seen[a.role] = 'no key placed by the set-up'; continue }
      // Lane L7 part 2f: a name the ssh here refuses on its command line (an
      // apostrophe) signs in by an ssh config file's User.
      const byConfig = nameRefusedOnCommandLine(a)
      const r = byConfig ? onHostByConfig(a, TOOLS.hostFacts) : onHost(a, TOOLS.hostFacts)
      const facts = TOOLS.readHostFacts(r.out)
      seen[a.role] = { status: r.status, ssh: r.ssh, byConfig, ...facts, err: r.status === 0 ? undefined : r.err }
      // The standard and administrator accounts must sign in, and on
      // windows-x64 the two apostrophe ones; the accounts of fact F16 are
      // read (the accounts step says when one does not).
      if (!mustSignIn(a.role) && r.status !== 0) continue
      expect(r.status, `${a.role}: ${r.err}`).toBe(0)
      expect(facts.arch, a.role).toBe(LEG.arch)
      expect(facts.os, a.role).toMatch(/^Microsoft Windows NT \d+\.\d+\.\d+/)
      expect(facts.admin, a.role).toBe(a.role === 'administrator')
    }
    note('accounts', seen)
  }, 240_000)

  // Lane L7 part 2f (the owner's rule of 6 Dec 2026: Sean O'Brien's name), on
  // windows-x64: the apostrophe-name account. The ssh here refuses its name
  // on its command line (valid_ruser; the 9.5p2 Windows ships carries the
  // check), so the app names it in a configuration file of its own
  // (ssh-user-file.ts), which includes the run's ssh config and so its key.
  if (LEG.id === 'windows-x64' && !X64_NODE_ROUND) {
    it('1b. an account named with a space and an apostrophe (lane L7 part 2f; 2.1.3-beta.44): the ssh here refuses its name on its command line, and the app reaches it by a configuration file of its own', async () => {
      const a = account('apostrophe-name')
      expect(a.user).toBe("aicc O'Brien")
      const reading: Record<string, unknown> = { user: a.user }
      try {
        // The ssh here, given the name on its command line (-G: no connection made).
        const g = spawnSync(hosts.ssh || 'ssh', ['-F', 'none', '-G', '-p', String(hosts.port), '-l', a.user, '--', hosts.host], { encoding: 'utf8', timeout: 30_000, windowsHide: true })
        reading.commandLine = { status: g.status, err: String(g.stderr ?? '').trim().slice(0, 300) }
        expect(g.status, JSON.stringify(reading.commandLine)).not.toBe(0)
        expect(String(g.stderr ?? '')).toContain('remote username contains invalid characters')
        // The app's Add asks its question.
        const q = await machinesWith(memoryStore()).prepare([{ id: 'e2e', label: 'e2e host', sessionType: 'ssh', sshConfig: { host: hosts.host, port: hosts.port, username: a.user, remoteOs: 'windows' } }], 'e2e')
        reading.prepare = q
        expect(q.ok, JSON.stringify(q)).toBe(true)
        // The app's own ssh signs in: the user in its file, the run's key in the included config.
        useKey(a)
        const n = newNonce()
        const r = await runScript(runner, { host: hosts.host, port: hosts.port, user: a.user }, 'probe', [n, newNonce(), newNonce(), WINDOWS_PROBE_CLIS], { firstConnection: true, host: { flavour: 'windows' } })
        const res = readScriptResult(r.stdout, n)
        reading.probe = { code: r.code, ok: res?.ok ?? null, err: r.stderr.slice(0, 600) }
        expect(res?.ok, JSON.stringify(reading.probe)).toBe(true)
        const read = readWindowsProbe(res!.values, WINDOWS_PROBE_CLIS)
        if (!read.ok) throw new Error(`the probe's answer did not read: ${read.key} ${read.why}`)
        reading.account = read.probe.account
        expect(read.probe.account.split('\\').pop()).toBe(a.user)
        expect(read.probe.home).toMatch(/\\aicc O'Brien(\.[^\\]+)?$/)
      } finally {
        note('apostrophe-name', reading)
      }
    }, 120_000)
  }

  it('2. the Windows host tools answer there in the C1 wrapper: SHA-256, size, owner and access list, a process by its id, and a command line as the administrator', () => {
    const std = account('standard')
    const admin = account('administrator')
    // A file and a folder this process reads too: the host is this runner.
    const windir = SYSTEM_ROOT
    const file = path.win32.join(windir, 'win.ini')
    const bytes = fs.readFileSync(file)
    const sums = onHost(std, [...TOOLS.sha256([file]), ...TOOLS.size([file]), ...TOOLS.ownerAndAccess([windir, file]), ...TOOLS.exists([windir, file, `${windir}\\aicc-e2e-no-such`]), ...TOOLS.text([file])])
    expect(sums.status, sums.err).toBe(0)
    expect(TOOLS.readSha256(sums.out).get(file)).toBe(createHash('sha256').update(bytes).digest('hex'))
    expect(TOOLS.readSize(sums.out).get(file)).toBe(bytes.length)
    const acl = TOOLS.readOwnerAndAccess(sums.out)
    note('owner-and-access', Object.fromEntries(acl))
    for (const p of [windir, file]) {
      expect(acl.get(p)?.owner, p).toMatch(/\S/)
      expect(acl.get(p)?.sddl, p).toMatch(/^O:.+D:/)
    }
    expect([...TOOLS.readExists(sums.out).values()]).toEqual(['dir', 'file', 'none'])
    // win.ini as UTF-8 text: what this process reads, its byte order mark aside.
    expect(TOOLS.readText(sums.out).get(file)?.replace(/^\uFEFF/, '')).toBe(bytes.toString('utf8').replace(/^\uFEFF/, ''))
    // A process by its id: this one, which every account sees by name, and one that does not run.
    const gone = 2 ** 31 - 2
    const self = path.win32.basename(process.execPath, '.exe')
    const procs = onHost(std, [...TOOLS.process(process.pid), ...TOOLS.process(gone), ...TOOLS.processesNamed(self)])
    expect(procs.status, procs.err).toBe(0)
    const names = TOOLS.readProcess(procs.out)
    expect(names.get(process.pid)).toBe(self)
    expect(names.get(gone)).toBeNull()
    expect(TOOLS.readProcessesNamed(procs.out)).toContain(process.pid)
    // A command line: the administrator's WMI read; the standard account's is a reading.
    const line = onHost(admin, [...TOOLS.commandLine(process.pid), ...TOOLS.processesWith('remote-windows-host.live.ts')])
    expect(line.status, line.err).toBe(0)
    expect(TOOLS.readCommandLine(line.out).get(process.pid) ?? '').toContain(path.win32.basename(process.execPath))
    // This run's own vitest names this file on its command line; the tool's own powershell is left out.
    expect(TOOLS.readProcessesWith(line.out).length).toBeGreaterThan(0)
    const asStandard = onHost(std, TOOLS.commandLine(process.pid))
    note('command-line-as-standard', { status: asStandard.status, answer: TOOLS.readCommandLine(asStandard.out).get(process.pid) ?? null, err: asStandard.err })
  }, 240_000)

  if (LEG.row) {
    const row = LEG.row
    it('3. the leg\'s row is a Windows row of the helper table that takes the host\'s answer (plan steps L1 and L3)', () => {
      expect(row.id).toBe(LEG.id)
      // By equality, as plan C8 selects a row (L1's HostSystem names it 'Windows').
      expect(row.os).toBe('Windows')
      expect(row.arches).toContain(LEG.arch)
    })

    // Step L7.4 (L7.8 on windows-arm64): one round per outer ssh shell, as the standard account.
    for (const shell of ROUND_SHELLS) {
      describe(`4. a round under ${SHELLS[shell].name} as the machine's ssh shell (plan step L7.4)`, () => {
        let r: Round | undefined
        const name = `${X64_NODE_ROUND ? 'x64node' : 'std'}-${shell}`
        const round = (): Round => {
          if (!r) throw new Error(`the ${name} round has no machine: its Add did not pass`)
          return r
        }
        beforeAll(() => { setDefaultShell(SHELLS[shell].path) })
        it(`E1 Add and Check under ${SHELLS[shell].name}: the record names the shell, and the three files there are the bundle's`, async () => {
          r = await addOn(name, account('standard'), shell)
          ran('E1', name)
        }, 300_000)
        if (X64_NODE_ROUND) {
          it(`E2 a Claude Code tab on the fake CLI under ${SHELLS[shell].name}, the app side x64 Node under emulation`, async () => {
            await cliTabOn(round(), false)
            ran('E2', name)
          }, 300_000)
        } else {
        it(`the spawn door's row under ${SHELLS[shell].name}: a config made in the New Session dialog, which names no Remote OS, takes a drive path to a folder with a space and an apostrophe on the machine Add recorded as Windows, still refuses &, and the dialog reads the machine's card the same way`, () => {
          doorRowOn(round())
        })
        it(`E5 the post-connect wrapper of ${SHELLS[shell].name}, run in it: the command first, Ctrl-C leaves the shell, exit 3 ends the tab`, async () => {
          await wrappersOn(round(), shell)
        }, 420_000)
        if (shell === 'cmd' || shell === 'git-bash') {
          it(`E13 a CLI tab's post-connect command under ${SHELLS[shell].name} runs from a file as typed, and the CLI starts with the environment it left`, async () => {
            await postFileOn(round(), shell)
          }, 420_000)
        }
        it(`E14 a container config's post-connect command under ${SHELLS[shell].name} runs on the machine as a step of its own, and its exit status is what the tab is told`, async () => {
          await machineStepOn(round(), shell)
        }, 420_000)
        it(`a setup token under ${SHELLS[shell].name} is in its program's environment, on no command line and in no file of the helper's`, async () => {
          await tokenOn(round(), shell)
        }, 300_000)
        it(`E6 a partner terminal under ${SHELLS[shell].name} opens in its folder`, async () => {
          await partnerOn(round(), shell)
        }, 180_000)
        it(`E2 and E3 a Claude Code tab on the fake CLI under ${SHELLS[shell].name}, its link dropped and back`, async () => {
          await cliTabOn(round(), true)
          ran('E2', name)
          ran('E3', name)
        }, 300_000)
        it(`E4 and E12 an SSH Persistent tab under ${SHELLS[shell].name}: kept through a quit, then ended on the machine and read as gone`, async () => {
          await keptTabOn(round())
        }, 300_000)
        it(`E8 parity with the fake CLI under ${SHELLS[shell].name}: a status line, a hook event and a tool call each reach this side once, and the program sees plan C11's names`, async () => {
          await parityOn(round())
        }, 300_000)
        if (shell === 'cmd') {
          it(`the machine's copy of the limits under ${SHELLS[shell].name}: a made-up file read by the field mode and by the holder's limits read over a tab's connection, and followed to the drawn fields`, async () => {
            await limitsCopyOn(round())
          }, 300_000)
          it(`the machine renews its own saved limits under ${SHELLS[shell].name}, a command-file install: a made-up sign-in, once; a run that hangs ends with the session (PARI42 PR 9)`, async () => {
            await readingOn(round())
          }, 600_000)
          it(`a stand-in Codex home's own settings reach an account folder there under ${SHELLS[shell].name}, written only over the file that was read (2.1.3-beta.42, #846)`, async () => {
            await codexSettingsOn(round())
          }, 300_000)
          it(`a Codex tab's start puts the app's skills where its CLI lists them there under ${SHELLS[shell].name}, and a start with the switches off takes them away (LEFT44)`, async () => {
            await codexSkillsOn(round())
          }, 300_000)
          it(`a held session's own conversation file there under ${SHELLS[shell].name}: listed and read over the app's own connection (2.1.3-beta.44)`, async () => {
            await conversationOn(round())
          }, 300_000)
        }
        it(`E11 the scrollback reading under ${SHELLS[shell].name}: the bundled console keeps every scrolled line, the system console as the control`, async () => {
          await scrollbackOn(round())
        }, 300_000)
        it(`a tab in a project folder under ${SHELLS[shell].name}: one in the profile is read, one under the drive root is skipped as mode (lane L8 part 1's hand-off)`, async () => {
          await projectsOn(round())
        }, 300_000)
        }
        it(`E7 Remove under ${SHELLS[shell].name}: nothing of it is left there`, async () => {
          await removeOn(round())
          r = undefined
          ran('E7', name)
        }, 180_000)
        afterAll(async () => {
          // A round that failed before its Remove: its machine goes anyway.
          if (r) await r.machines.remove(r.m.did).catch(() => undefined)
        })
      })
    }

    // 2.1.3-beta.31 (lane L10's fix round): Add from a config made in the New
    // Session dialog, asked again for Windows, then the door row on that record, then Remove.
    if (!X64_NODE_ROUND) {
      describe('4b. Add from a config made in the New Session dialog, which names no Remote OS', () => {
        const askedAgainRow = async (name: string, shell: ShellId): Promise<void> => {
          setDefaultShell(SHELLS[shell].path)
          // Lane L18: the first question's sh probe, read on its own first. 2.1.3-beta.43: nothing of
          // its text is in the command, so under either shell the one program not found is /bin/sh
          // itself (under cmd.exe, whose words for a path name no program, none is named), and ssh
          // ends with that shell's exit, never its own 255 (before, cmd.exe ran pieces of the text).
          const sh = await shProbeReading(name, account('standard'))
          const unfound = [...`${sh.stdout}\n${sh.stderr}`.matchAll(/'([^']*)' is not recognized/g)].map((m) => m[1])
          expect(unfound.filter((w) => w !== '/bin/sh'), sh.stderr).toEqual([])
          expect(sh.code, sh.stderr).not.toBe(0)
          expect(sh.code, sh.stderr).not.toBe(255)
          expect(sshEndUnexplained(sh), sh.stderr).toBe(false)
          shProbeTimes(name, account('standard'))
          const r = await addAskedAgainOn(name, account('standard'), shell)
          try {
            doorRowOn(r)
          } finally {
            await removeOn(r)
          }
        }
        it('under Windows PowerShell: the first question is for a Linux machine or a Mac, the machine is found to be Windows with nothing installed, the question is asked again with the Windows files and that answer adds it; the spawn door\'s row on its record; then Remove', async () => {
          await askedAgainRow('dialog-powershell', 'powershell')
        }, 420_000)
        // Under cmd.exe (the ssh shell Windows OpenSSH has when none is set) the first, sh,
        // probe's ssh ended with 255 and none of the lines sshFailure names while its text was in
        // the command. Before lane L18, machines.ts read that as ssh not reaching the machine: Add
        // said "<host> could not be reached: ssh could not connect to it." and the question was
        // never asked again (run 47769726818, both Windows legs; the reading dialog-cmd-add-first),
        // so this row was marked expected to fail. From 2.1.3-beta.43 the text goes on the input and
        // cmd.exe only finds no /bin/sh; the Windows probe runs next.
        it('under cmd.exe: the sh probe finds no /bin/sh and runs nothing else, the machine is found to be Windows, the question is asked again with the Windows files and that answer adds it; the spawn door\'s row on its record; then Remove', async () => {
          await askedAgainRow('dialog-cmd', 'cmd')
        }, 420_000)
      })
    }

    // Step L7.4: the accounts of fact F16 and the administrator, under cmd.exe (plan C14).
    if (ROUND_ACCOUNTS.length > 0) {
      describe('5. the accounts of fact F16 and the administrator, under cmd.exe (plan C14, step L7.4)', () => {
        beforeAll(() => { setDefaultShell(SHELLS.cmd.path) })
        for (const role of ROUND_ACCOUNTS) {
          // Lane L7 part 2f: the apostrophe-profile round runs E8 too: its
          // hook and status line commands hold the apostrophe of its profile
          // folder, run through Git Bash as Claude Code runs them.
          const parity = role === 'apostrophe-profile'
          it(parity ? `E1, E2, E8 and E7 as the ${role} account: its profile folder, the helper's path and the session's commands hold an apostrophe` : `E1, E2 and E7 as the ${role} account`, async () => {
            const a = account(role)
            const r = await addOn(role, a, 'cmd')
            ran('E1', role)
            if (parity) {
              note(`${role}-home`, r.m.home)
              expect(r.m.home, 'the profile folder holds an apostrophe').toContain("'")
              expect(remoteHelperCommands(r.m, 'rm0').helperPath, 'the helper\'s path holds the apostrophe').toContain("'")
            }
            try {
              await cliTabOn(r, false)
              ran('E2', role)
              if (parity) await parityOn(r)
            } finally {
              await removeOn(r)
            }
            ran('E7', role)
          }, 600_000)
        }
      })
    }
  } else {
    note('row', `not checked: the helper table has no ${LEG.id} row yet (plan steps L1 and L3 add it)`)
  }
})
