/**
 * Restart Claude Code on its machine, keeping the conversation:
 * the app's own remote-helper code, under Node, against the CI
 * runner's key sshd over real ssh, with the real helper and REAL Claude Code
 * 2.1.332, pointed at probe P11's model stand-in on this computer's loopback.
 *
 * Where it runs: the dispatch-only `remote-helper-e2e` job of ci.yml, after
 * the paste check (never beside it: both use the account's ~/.aicc and the
 * env file the rc step reads), against the key sshd on 127.0.0.1 (UsePAM no,
 * before the logind check changes logind: SSH Persistent tabs are kept
 * there); and from 2.1.3-beta.29 (plan step L5.9) the dispatch-only
 * `remote-helper-e2e-macos` job's macos-arm64 entry, a Mac host, after its
 * folder check, against its own sshd on 127.0.0.1, whose ~/.zshrc reads the
 * env file (a Mac keeps an SSH Persistent tab until it is ended: no logind,
 * machines.ts logoutCleanUp); and from 2.1.3-beta.30 (plan step L7.5.2,
 * lane L7 part 2b's fix round) the dispatch-only
 * `remote-helper-e2e-windows` job's two legs, a Windows host: the runner's
 * own OpenSSH server on 127.0.0.1, as the hosts file's standard account
 * (its key named in this computer's ssh config for the run), the
 * administrator account's key for the process reads WMI gives only an
 * administrator. There the CLI wrapper is a `.cmd` (no `exec`, no `$$`):
 * it logs the generation, and the CLI's process is found under the
 * holder's by its parent. The model stand-in's address comes from the
 * account's own variable (ANTHROPIC_BASE_URL, set by the job's accounts
 * step to ACCOUNT_BASE_URL below, plan C11), forwarded here to the
 * stand-in's port, and not from an env file an rc file reads. It is not part of any other suite
 * (vitest.config.ts does not include tests/live), and it fails, never skips,
 * when what it needs is not given:
 *   npx vitest run --config vitest.live.config.ts tests/live/remote-restart.live.ts --retry=0
 *
 * What it takes, from the environment (no secret anywhere):
 *   REMOTE_HELPER_HOSTS     the job's hosts file (the key sshd)
 *   REMOTE_RESTART_CLAUDE   the absolute path of the real Claude Code 2.1.332 the job installed
 *   REMOTE_HELPER_BIN       the leg's helper (the static Linux one, or a Mac one), which Add installs
 *   REMOTE_HELPER_MANIFEST  its manifest, as for the installer
 *   REMOTE_HELPER_NEVER     hosts to refuse, beside the hosts file's "never" (./never-hosts.ts)
 *   REMOTE_HELPER_OUT       a folder for the readings (optional)
 *   REMOTE_RESTART_CODEX    on a Windows leg: the real Codex the job installed (its
 *                           shim), for fact F11's version and first screen
 *   REMOTE_RESTART_GIT_HIDDEN  on a Windows leg, `1`: fact F10's run, a job
 *                           step having hidden Git for Windows (another puts it
 *                           back, always): Add, one start of real Claude Code
 *                           read as it goes, then Remove
 *   REMOTE_RESTART_ACCOUNT  on a Windows leg, the set-up's role of the account
 *                           the check runs as (optional; the standard one when
 *                           unset). Lane L7 part 2f's second F10 run names
 *                           apostrophe-profile: its profile folder holds an
 *                           apostrophe (tests/live/windows-host-setup.ps1)
 *   REMOTE_RESTART_ONE_START  on a Windows leg with Git for Windows there, `1`:
 *                           F10's one start, read as it goes, with Claude Code
 *                           running the session's hook and status line commands
 *                           through Git Bash (lane L7 part 2f's fix round: as
 *                           apostrophe-profile, its commands holding `"'"`)
 *   REMOTE_HELPER_ROW, REMOTE_HELPER_ARCH, REMOTE_HELPER_RC_FILE
 *                           the leg (2.1.3-beta.29): its row of the helper table and
 *                           the host's expected answers (tests/live/host-tools.ts);
 *                           in CI each is given, on a host line none is needed for
 *                           Linux x86-64
 *
 * In order:
 *   1. Add and Check: the Machines card names the Codex version the Check
 *      found there (the stand-in Codex on the login PATH: 0.157.1), and the
 *      route keeps an SSH Persistent tab there until it is ended.
 *   2. A Claude Code tab kept until it is ended, launched as the app
 *      launches one (remoteLaunchOf), whose CLI is a wrapper of the run's own
 *      that logs a "generation" and its pid, then runs the real Claude Code:
 *      a turn reaches the model and its hook events name its conversation.
 *   3. An update stood in for (the generation goes to 2), then Restart
 *      Claude Code on its machine as the app does it (endAtRestart, then the
 *      tab's kill, then its start with replaceKept, resuming its
 *      conversation by id): the session there ended (its holder and the CLI
 *      it ran are gone), a new holder and CLI run (generation 2, each
 *      another process by its pid and its start time: a pid alone is given
 *      again, run 48189873279), the launch carries `--resume <id>`, and its
 *      first turn reaches the model carrying the earlier one.
 *   4. A start with replaceKept that still finds the session running (a
 *      plain Restart let go of it, as when the earlier end is not done): it
 *      is ended first and the CLI launched again (generation 3), never
 *      attached to.
 *   4b. (2.1.3-beta.42, PARI42 PR 4) Two tabs in one folder, each with a conversation of its own (and the first tab's a
 *      third in that folder): each is restarted on ITS OWN conversation by its id, never on the newest one in the folder
 *      (the launch carries `--resume <its id>`, never the other's, never `--continue`), one holder of its session runs
 *      after its start, and its first turn carries its own earlier one, not the other tab's.
 *   5. End and Remove.
 *   6. On windows-x64 (plan step L6.3, carried by lane L7 part 2e): for the
 *      space-name and non-ascii-profile accounts, and the apostrophe-profile
 *      one (lane L7 part 2f), each its own machine Added here, real Codex
 *      started through its npm shim with its hook value a TOML multi-line
 *      literal on cmd.exe's line: its first screen drawn, still running;
 *      then Remove.
 *
 * What it cannot reach (each named in the job's comment): Claude Code's own
 * "Update installed" notice (auto-update is off here, and nothing is
 * installed; the screen rule is unit tested, claude-update-notice.test.ts),
 * a Codex tab's restart there (the same door and kill; unit tested by the
 * "Restart Codex on its machine" case of restart-program.test.ts), the
 * renderer's menu and one-click offer (unit tested,
 * remote-restart-control.test.tsx), and a machine whose logind ends a
 * login's processes (its tabs are not kept, and their Restart already
 * launched the CLI again: the logind check). On a Windows leg the card's
 * Codex version is a reading (the Windows Check reads no version from the
 * stand-in Codex's shim), and two more readings are taken there: fact
 * F11, real Codex's version and first screen (asserted on windows-x64, a
 * reading on windows-arm64 for fact F12), and fact F10 in its own run.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawnSync } from 'child_process'
import * as fs from 'fs'
import * as net from 'net'
import * as os from 'os'
import * as path from 'path'
import { createRequire } from 'module'
import { RemoteMachines, type MachineStore, type RemoteMachineRecord } from '../../src/main/remote-helper/machines'
import { execArgv, nodeSshRunner, sshEnv, type SshRunner, type SshTarget } from '../../src/main/remote-helper/ssh-exec'
import { RemoteHelperPty, remoteSessionId } from '../../src/main/remote-helper/session'
import { remoteLaunchOf, type RemoteSignalDeps } from '../../src/main/remote-helper'
import { claudeRemoteConversation, claudeRemoteLaunch } from '../../src/main/providers/claude/remote-launch'
import { codexRemoteLaunch } from '../../src/main/providers/codex/remote-launch'
import { listKept } from '../../src/main/remote-helper/kept'
import { claudeRemoteReview } from '../../src/main/providers/claude/remote-review'
import { codexRemoteReview } from '../../src/main/providers/codex/remote-review'
import { readClaudeScreen } from '../../src/shared/claude-screen'
import { readXtermScreen } from '../../src/shared/codex-screen'
import { Terminal } from '@xterm/headless'
import { machineCliVersions } from '../../src/shared/remote-machines'
import { routeSshTab } from '../../src/main/remote-helper/route'
import type { HolderKind } from '../../src/main/remote-helper/scripts'
import type { HolderRecord } from '../../src/main/session-helper/protocol'
import { readBundledHostHelper, type BundledHostHelper } from '../../src/main/remote-helper/manifest'
import type { ProviderRemoteLaunch } from '../../src/main/providers/types'
import { hostActions, legOf, readWindowsAnswer, sameProcess, windowsCommand, windowsTools, type HostProcess } from './host-tools'
import { checkTarget } from './never-hosts'
import { makeWindowsBundle } from './windows-bundle'

const need = (name: string): string => {
  const v = process.env[name]
  if (!v) throw new Error(`${name} is not set: this check needs it (see the file's header)`)
  return v
}
/** The leg this run is on: its row of the helper table and the host's
 *  expected answers (tests/live/host-tools.ts). */
const LEG = legOf()
/** What the check does on the host, as commands for the leg's system
 *  (tests/live/host-tools.ts; plan 2.1.3-beta.30, step L7.5.1). */
const ACTIONS = hostActions(LEG)
/** A Windows leg (plan step L7.5.2): the host is the runner's own. */
const WINDOWS = LEG.os === 'Windows'
/** Fact F10's run (plan step L7.5.3): Git for Windows hidden by a job step. */
const GIT_HIDDEN = WINDOWS && process.env.REMOTE_RESTART_GIT_HIDDEN === '1'
/** Lane L7 part 2f's fix round (the independent review's MAJOR): F10's one
 *  start with Git for Windows there, so Claude Code runs the session's hook
 *  and status line commands through Git Bash (ADR-030 probe P16), each
 *  command reaching bash.exe as one argument of its command line. */
const GIT_BASH_START = WINDOWS && !GIT_HIDDEN && process.env.REMOTE_RESTART_ONE_START === '1'
/** One start of real Claude Code, read as it goes, then Remove: F10's shape,
 *  Git for Windows hidden or there. */
const ONE_START = GIT_HIDDEN || GIT_BASH_START
/** On a Windows leg, the set-up's role of the account the check runs as
 *  (lane L7 part 2f: apostrophe-profile in the second F10 run). */
const ACCOUNT_ROLE = WINDOWS ? (process.env.REMOTE_RESTART_ACCOUNT || 'standard') : 'standard'
/** The Windows host tools, for the administrator's process reads. */
const TOOLS = windowsTools()
/** The model stand-in's address as the job's accounts step sets it for each
 *  account (ACCOUNT_VARIABLES in ci.yml, pinned equal by
 *  remote-helper-e2e-job.test.ts): on a Windows leg the check forwards it
 *  to the stand-in's own port. */
const ACCOUNT_BASE_URL = 'http://127.0.0.1:47821'
const CODEX_VERSION = '0.157.1'

const OUT = process.env.REMOTE_HELPER_OUT
const readings: Record<string, unknown> = {}
const note = (k: string, v: unknown) => { readings[k] = v }
/** A mutation run's faults (lane L7 part 2b's third fix round, the second
 *  recheck's NIT), each by name: empty except in a mutation run's own
 *  commit, undone by the next. `stop-hook-git-bash-form`: in fact F10's run
 *  only, the session's Stop hook alone is written in Git Bash's one-word
 *  form, which PowerShell reads as an expression and fails. Plan step
 *  L6.3's check (lane L7 part 2e), each for one account's run:
 *  `hook-basic-string@<role>`: the hook entries' value written as the
 *  TOML basic string the fix replaced (double quotes on the npm shim's
 *  line); `toml-unreadable@<role>`: the multi-line literal left open, so
 *  the CLI cannot read the value. Lane L7 part 2f: `mark-bare@<role>`, in
 *  the run as that account, the session's hook and status line commands
 *  with each apostrophe bare (not given in double quotes), Git for Windows
 *  hidden (PowerShell runs them) or there (Git Bash does). */
const MUTANTS: ReadonlySet<string> = new Set<string>([])
note('mutants', [...MUTANTS])

const req = createRequire(__filename)
interface StandInEvent { ev: string; t?: number; path?: string; kind?: string; run?: string | null }
const { createModelStandIn } = req('../../helper/probes/p11-model-stand-in.cjs') as { createModelStandIn: (o: { onEvent: (e: StandInEvent) => void }) => { listen(): Promise<number>; close(): Promise<void> } }
/** The Claude Code this check runs, and the made-up key its config approves (no secret: the stand-in takes any). */
const CLAUDE_VERSION = '2.1.332'
const FAKE_KEY = 'sk-ant-e2e-fake-key-not-real-0000000000'
/** The env file the job's rc step reads in an interactive login shell (the paste check's, gone by now). */
const ENV_FILE = '.aicc-e2e-paste-env'
/** The run's own folder on the machine, as its shape must read before anything is removed there. */
const HOST_DIR_RE = WINDOWS ? /^[A-Za-z]:\\[^"%&^<>|*?\r\n]+\\aicc-restart\.[A-Za-z0-9]+$/ : /^\/[A-Za-z0-9._/-]+\/aicc-restart\.[A-Za-z0-9]+$/
/** A path in the run's folder there, in the host's spelling. */
const inDir = (...names: string[]): string => [hostDir, ...names].join(WINDOWS ? '\\' : '/')
const TAB = 'e2e-restart-claude'
const SID = remoteSessionId(TAB)

const events: StandInEvent[] = []
let standIn: { listen(): Promise<number>; close(): Promise<void> } | undefined
let claude = ''
let wrapper = ''
let hostDir = ''
/** The ssh program, and on a Windows leg the administrator account. */
let ssh = 'ssh'
let admin: { user: string; key: string } | undefined
/** On a Windows leg: the forwarder of ACCOUNT_BASE_URL, and this computer's ssh config as found. */
let forward: { close(): Promise<void>; connections(): number } | undefined
const SSH_CONFIG = path.join(os.homedir(), '.ssh', 'config')
let configAsFound: Buffer | null | undefined
/** On a Windows leg: the hosts file's accounts (tests/live/windows-host-setup.ps1). */
let accounts: Array<{ role: string; user: string; key: string }> = []
/** On a Windows leg: this computer's ssh config names one account's key, for the app's own ssh. */
function useKey(role: string, file: string): void {
  const key = file.split('\\').join('/')
  if (/["\r\n]/.test(key)) throw new Error(`the key file's path cannot go in an ssh config: ${JSON.stringify(file)}`)
  fs.writeFileSync(SSH_CONFIG, `# tests/live/remote-restart.live.ts: the ${role} account's key, for the app's own ssh\nHost ${target.host}\n  IdentityFile "${key}"\n  IdentitiesOnly yes\n`)
}
let dropBundle: (() => void) | undefined
/** The conversation the tab's hook events named (the package's conversationOf). */
let conversation: string | null = null
/** 2.1.3-beta.42 (PARI42 PR 4): each tab's own, by its app session id (the two tabs of leg 4b). */
const conversationsByTab = new Map<string, string>()
const tabs: RemoteHelperPty[] = []
/** The tabs leg 4b starts: ended by it, and by the clean-up if it fails, and never the last of `tabs` that leg 5 ends. */
const ownTabs: RemoteHelperPty[] = []

let target: SshTarget
let helper: BundledHostHelper
let inUse = 0
const logs: string[] = []
const log = (m: string) => { logs.push(m) }
const shown: string[] = []
let runner: SshRunner
let machines: RemoteMachines
let machine: RemoteMachineRecord

function memoryStore(): MachineStore {
  let v: unknown = null
  return { read: () => v, write: (x) => { v = JSON.parse(JSON.stringify(x)) } }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function until(what: string, ok: () => boolean | Promise<boolean>, ms = 60_000, every = 50): Promise<void> {
  const start = Date.now()
  while (!(await ok())) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await sleep(every)
  }
}

/** A line of this file's own before the command's output: the rc file's line is dropped. */
const OWN = 'AICC-RESTART-E2E-OUTPUT'
function sshRun(command: string, input?: Buffer): { code: number | null; out: string } {
  const r = spawnSync(ssh, execArgv(target, { version: null }, ACTIONS.framed(OWN, command)), { input: input ?? Buffer.alloc(0), env: sshEnv(process.env), timeout: 60_000, windowsHide: true })
  return { code: r.status, out: ACTIONS.output(OWN, String(r.stdout ?? '')) }
}

/** On a Windows leg: a body run as the administrator account, by its key
 *  (WMI's process reads answer an administrator only, fact F15). */
function asAdministrator(body: readonly string[]): { status: number | null; out: Buffer; err: string } {
  if (!admin) throw new Error('the hosts file names no administrator account')
  const c = windowsCommand(body)
  const args = ['-F', 'none', '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', 'PreferredAuthentications=publickey', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=20', '-i', admin.key, '-p', String(target.port), '-l', admin.user, '--', target.host, c.command]
  const r = spawnSync(ssh, args, { input: Buffer.alloc(0), timeout: 90_000, windowsHide: true })
  const err = Buffer.from(r.stderr ?? '')
  return { status: readWindowsAnswer(err, c.nonce).status, out: Buffer.from(r.stdout ?? ''), err: err.toString('utf8').slice(0, 600) }
}

/** On a Windows leg: the real CLI's process under holder `holder` (a .cmd
 *  wrapper logs no process id: plan step L7.5.2), by each process's parent. */
function cliUnder(holder: number): number {
  const r = asAdministrator(TOOLS.tree(holder))
  if (r.status !== 0) throw new Error(`the process tree under ${holder} did not read: ${r.err}`)
  // Beta.36 lane HOSTKILL: walked here from the host's list (treeOf: each process made at or after its parent).
  const family = TOOLS.readTree(r.out, holder)
  const name = path.win32.basename(claude).toLowerCase()
  const clis = family.filter((p) => p.pid !== holder && p.name.toLowerCase() === name && !family.some((q) => q.pid === p.parent && q.name.toLowerCase() === name))
  note(`tree-${holder}`, family)
  if (clis.length !== 1) throw new Error(`not one ${name} under holder ${holder}: ${JSON.stringify(family)}`)
  return clis[0].pid
}

/** The holder's own command line holds its session: `--session <sid>` on a POSIX host, the session on a Windows one. */
const HOLDER_WORD = (): string => WINDOWS ? SID : `--session ${SID}`

/** A word for the host's shell, quoted so it stays one word. */
const quoted = (s: string) => ACTIONS.quoted(s)

/** A file of the run's own written on the machine, private to the account. */
function put(file: string, text: string, mode = '600'): void {
  const p = ACTIONS.putFile(file, mode, text)
  const r = sshRun(p.command, p.input)
  if (!ACTIONS.wroteFile(r.out)) throw new Error(`${file} was not written on the machine`)
}

/** Whether process `pid` runs there with `word` on its command line: never a pid alone. */
function runsThere(pid: number, word: string): boolean {
  const out = WINDOWS ? asAdministrator([ACTIONS.runsWith(pid, word)]).out.toString('utf8') : sshRun(ACTIONS.runsWith(pid, word)).out
  const runs = ACTIONS.readRunsWith(out)
  if (runs === null) throw new Error(`the machine did not answer whether ${pid} runs`)
  return runs
}

/** Process `pid`'s start time there, `''` when it does not run (WMI's
 *  CreationDate on a Windows leg, read as the administrator as runsThere is). */
function startedThere(pid: number): string {
  const out = WINDOWS ? asAdministrator([ACTIONS.startedAt(pid)]).out.toString('utf8') : sshRun(ACTIONS.startedAt(pid)).out
  const start = ACTIONS.readStartedAt(out)
  if (start === null) throw new Error(`the machine did not answer when ${pid} started`)
  return start
}

/** Process `pid` there, running, named by its pid and its start time (lane
 *  L15's fix round, run 48189873279: on windows-arm64 the CLI a Restart
 *  started had the earlier CLI's pid, 11208, the earlier one already gone,
 *  so a pid alone cannot tell the two apart). */
function processThere(pid: number): HostProcess {
  const start = startedThere(pid)
  if (!start) throw new Error(`process ${pid} does not run there`)
  return { pid, start }
}

/** Whether process `p` still runs there with `word` on its command line: a
 *  process given its pid since is another one, so `p` is gone. */
function stillRuns(p: HostProcess, word: string): boolean {
  if (!runsThere(p.pid, word)) return false
  const start = startedThere(p.pid)
  return start !== '' && sameProcess(p, { pid: p.pid, start })
}

/** The helper's list mode on the machine: the holders it keeps (the app's
 *  own list exec, kept.ts listKept, with the machine's table and hash). */
async function holders(): Promise<HolderRecord[]> {
  const listed = await listKept({ runner, installId: machines.installId(), log }, machine)
  if (!listed.ok) throw new Error(`list mode did not answer: ${listed.why}`)
  return [...listed.sessions]
}

/** The holder list mode shows for the tab's session, running, by its pid
 *  and its start time; once it shows one that is not the process `not` (a
 *  new holder given the earlier one's pid is another holder). */
async function holderOf(not?: HostProcess): Promise<HostProcess> {
  let found: HostProcess | undefined
  await until('list mode to show the tab\'s holder', async () => {
    for (const s of await holders()) {
      if (s.session !== SID) continue
      const start = startedThere(s.pid)
      if (start && !(not && sameProcess(not, { pid: s.pid, start }))) { found = { pid: s.pid, start }; return true }
    }
    return false
  }, 30_000, 1000)
  return found!
}

/** The wrapper's log: one line per CLI start, its generation and (the sh
 *  wrapper's only) pid; 0 from the .cmd wrapper, whose CLI is found under
 *  its holder instead (cliUnder). */
function generations(): Array<{ gen: number; pid: number }> {
  const out = sshRun(ACTIONS.readFile(inDir('generations.log'))).out
  return out.split('\n').map((l) => /^gen (\d+)(?: (\d+))?$/.exec(l.trim())).filter((m): m is RegExpExecArray => m !== null).map((m) => ({ gen: Number(m[1]), pid: Number(m[2] ?? 0) }))
}

/** The CLI of the holder `holder`'s start: the sh wrapper logs it, the .cmd one is found. */
function cliOf(holder: number, gens: Array<{ pid: number }>): number {
  return WINDOWS ? cliUnder(holder) : gens[gens.length - 1].pid
}

/** A generation as the wrapper reads it: a line the .cmd's `set /p` takes whole. */
const generationText = (n: number): string => `${n}${WINDOWS ? '\r\n' : '\n'}`

/** On a Windows leg: ACCOUNT_BASE_URL's port on this computer's loopback,
 *  each connection piped to the stand-in's own port. */
function forwardTo(port: number): Promise<{ close(): Promise<void>; connections(): number }> {
  let n = 0
  const open = new Set<net.Socket>()
  const server = net.createServer((a) => {
    n++
    const b = net.connect(port, '127.0.0.1')
    open.add(a)
    open.add(b)
    const end = () => { a.destroy(); b.destroy(); open.delete(a); open.delete(b) }
    a.on('error', end)
    b.on('error', end)
    a.on('close', end)
    b.on('close', end)
    a.pipe(b)
    b.pipe(a)
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(Number(new URL(ACCOUNT_BASE_URL).port), '127.0.0.1', () => resolve({
      connections: () => n,
      close: () => new Promise<void>((done) => { for (const s of open) s.destroy(); server.close(() => done()) }),
    }))
  })
}

/** The kinds of the tab's hook events that reached the app, in order. */
const kindsSeen: string[] = []

/** How many status lines of the tab reached the app (a reading of F10's runs: the helper's status mode ran). */
let statusLines = 0

/** The tab's signals: only its hook events are read, for the conversation they name and their kinds; its status lines are counted. */
const signals: RemoteSignalDeps = {
  toolsServed: () => false,
  status: () => { statusLines++ },
  event: (tab, e) => {
    kindsSeen.push(e.kind)
    const id = claudeRemoteConversation(e.payload)
    if (!id) return
    conversationsByTab.set(tab, id)
    if (tab === TAB) conversation = id
  },
  serve: () => false,
  ended: () => {},
}

/** The Stop hook of a session's settings file in Git Bash's one-word form
 *  (the mutation `stop-hook-git-bash-form`): its first word, the helper's
 *  path, single-quoted, so PowerShell reads it as an expression. */
function stopHookInGitBashForm(text: string): string {
  const s = JSON.parse(text) as { hooks?: Record<string, Array<{ hooks?: Array<{ command?: string }> }>> }
  for (const entry of s.hooks?.Stop ?? []) {
    for (const h of entry.hooks ?? []) {
      const at = typeof h.command === 'string' ? h.command.indexOf(' hook ') : -1
      if (at > 0) h.command = `'${h.command!.slice(0, at)}'${h.command!.slice(at)}`
    }
  }
  return `${JSON.stringify(s, null, 2)}\n`
}

/** Lane L7 part 2f's `mark-bare` mutation: each apostrophe the session's
 *  hook and status line commands give in double quotes, bare. */
function markBare(text: string): string {
  const s = JSON.parse(text) as { statusLine?: { command?: string }; hooks?: Record<string, Array<{ hooks?: Array<{ command?: string }> }>> }
  const bare = (c: string): string => c.split(`"'"`).join("'")
  if (typeof s.statusLine?.command === 'string') s.statusLine.command = bare(s.statusLine.command)
  for (const entries of Object.values(s.hooks ?? {})) {
    for (const entry of entries) for (const h of entry.hooks ?? []) if (typeof h.command === 'string') h.command = bare(h.command)
  }
  return `${JSON.stringify(s, null, 2)}\n`
}

const STOP_HOOK_GIT_BASH = GIT_HIDDEN && MUTANTS.has('stop-hook-git-bash-form')
const MARK_BARE = MUTANTS.has(`mark-bare@${ACCOUNT_ROLE}`)

/** The tab's provider launch: Claude Code's own, but under the mutation
 *  `stop-hook-git-bash-form` in fact F10's run, its Stop hook broken alone,
 *  and under `mark-bare@<role>` each apostrophe of its commands bare. */
const claudeVia: ProviderRemoteLaunch = !(STOP_HOOK_GIT_BASH || MARK_BARE) ? claudeRemoteLaunch : {
  ...claudeRemoteLaunch,
  launch: (o, m, h, reads) => {
    const l = claudeRemoteLaunch.launch(o, m, h, reads)
    const fault = (t: string): string => (MARK_BARE ? markBare(STOP_HOOK_GIT_BASH ? stopHookInGitBashForm(t) : t) : stopHookInGitBashForm(t))
    return { ...l, files: l.files.map((f) => (f.name === 'settings.json' ? { ...f, content: fault(f.content) } : f)) }
  },
}

/** Plan step L6.3's launch for account `role`: Codex's own, but under a
 *  mutation (`hook-basic-string@<role>`, `toml-unreadable@<role>`) its hook
 *  entries' TOML value rewritten. */
function codexVia(role: string): ProviderRemoteLaunch {
  const basic = MUTANTS.has(`hook-basic-string@${role}`)
  const open = MUTANTS.has(`toml-unreadable@${role}`)
  if (!basic && !open) return codexRemoteLaunch
  const rewrite = (a: string): string => a.replace(/command='''(.*?)''',/, (_all, c: string) => basic ? `command="${c.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}",` : `command='''${c},`)
  return {
    ...codexRemoteLaunch,
    launch: (o, m, h, reads) => {
      const l = codexRemoteLaunch.launch(o, m, h, reads)
      return { ...l, args: l.args.map((a) => (a.startsWith('hooks.') ? rewrite(a) : a)) }
    },
  }
}

/** The tab, launched as the app launches an SSH Persistent one there
 *  (remoteLaunchOf: its config folder, the project folder, `resumes` and the
 *  conversation as the start after a Restart hands them), kept until it is
 *  ended, as the route says for this machine; `replaceKept` as the start
 *  after Restart Claude Code on its machine is given it. */
function claudeTab(o: { resumes: boolean; conv?: string; replaceKept?: boolean; tab?: string }) {
  const id = o.tab ?? TAB
  const m: RemoteMachineRecord = { ...machine, claudePath: wrapper, check: { ...machine.check, at: Date.now(), ok: true } }
  const plan = remoteLaunchOf(claudeVia, m, { ssh: { host: target.host, port: target.port, username: target.user, remotePath: inDir('project') } }, null, () => true, remoteSessionId(id), 120, 40, false, o.resumes, { configDir: inDir('config'), ...(o.conv ? { conversation: o.conv } : {}) })
  const pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, kind: 'until-ended', ...(o.replaceKept ? { replaceKept: true } : {}), signals, log })
  // The tab of the file's own flow is the last of `tabs`; the tabs of leg 4b are kept apart.
  if (id === TAB) tabs.push(pty)
  else ownTabs.push(pty)
  const at = shown.push('') - 1
  const term = new Terminal({ cols: 120, rows: 40, scrollback: 0, allowProposedApi: true })
  drawn.set(pty, term)
  pty.onData((x) => { shown[at] += x; term.write(x) })
  return { pty, plan }
}

/** Each tab's own output drawn as a terminal of its size draws it, for a
 *  tab that reads no holder screen: a Claude Code tab on a Mac host, where
 *  session.ts offers the screen read with the Linux clipboard stand-in only
 *  (2.1.3-beta.29, plan step L5.9). */
const drawn = new Map<RemoteHelperPty, Terminal>()

/** The tab's screen as the drawn output shows it, once the terminal has taken what it was given. */
async function drawnScreen(pty: RemoteHelperPty): Promise<ReturnType<typeof readXtermScreen>> {
  const term = drawn.get(pty)
  if (!term) return []
  await new Promise<void>((r) => term.write('', r))
  return readXtermScreen(term)
}

/** The tab's holder screen, as Claude Code's screen reads it ('ready': its
 *  prompt waits); where the tab reads none there, its own output drawn. */
async function claudeScreen(pty: RemoteHelperPty): Promise<string> {
  const read = pty.screenRead
  if (!read) return readClaudeScreen(await drawnScreen(pty)).screen
  try { return readClaudeScreen((await read()).lines).screen } catch { return 'no-screen' }
}

/** The holder's screen as text, for a reading; where the tab reads none there, its own output drawn. */
async function screenText(pty: RemoteHelperPty): Promise<string> {
  if (!pty.screenRead) return `(its own output drawn)\n${(await drawnScreen(pty)).map((l) => l.text).join('\n')}`
  try { return (await pty.screenRead()).lines.map((l) => l.text).join('\n') } catch (err) { return `(no screen read: ${(err as Error).message})` }
}

async function ready(pty: RemoteHelperPty, what: string): Promise<void> {
  try {
    await until(`Claude Code's prompt on the holder's screen (${what})`, async () => (await claudeScreen(pty)) === 'ready', 120_000, 500)
  } catch (err) {
    note(`screen-${what}`, await screenText(pty))
    throw err
  }
}

/** Types a prompt as a user does (the text, then Enter a little later) and waits for the turn it starts. */
async function turn(pty: RemoteHelperPty, text: string, run: string, what: string): Promise<void> {
  const from = events.length
  pty.write(text)
  await sleep(700)
  pty.write('\r')
  await until(what, () => events.slice(from).some((e) => e.ev === 'request' && e.path === '/v1/messages' && e.kind === 'turn' && e.run === run), 120_000, 250)
}

beforeAll(async () => {
  const hosts = JSON.parse(fs.readFileSync(need('REMOTE_HELPER_HOSTS'), 'utf8')) as { host?: unknown; user?: unknown; port?: unknown; never?: unknown; ssh?: unknown; accounts?: Array<{ role?: unknown; user?: unknown; key?: unknown }> }
  // A Windows leg's hosts file names its accounts (tests/live/windows-host-setup.ps1):
  // the standard one is the machine's, its key named for the app's ssh; the
  // administrator's key is for the process reads.
  const accountOf = (role: string) => {
    const a = (hosts.accounts ?? []).find((x) => x.role === role)
    if (!a || typeof a.user !== 'string' || typeof a.key !== 'string') throw new Error(`the Windows hosts file names no ${role} account`)
    return { user: a.user, key: a.key }
  }
  const std = WINDOWS ? accountOf(ACCOUNT_ROLE) : undefined
  admin = WINDOWS ? accountOf('administrator') : undefined
  target = { host: String(hosts.host), user: std ? std.user : String(hosts.user), port: Number(hosts.port ?? 22) }
  if (std) {
    if (typeof hosts.ssh === 'string' && hosts.ssh) ssh = hosts.ssh
    accounts = (hosts.accounts ?? []).flatMap((x) => typeof x.role === 'string' && typeof x.user === 'string' && typeof x.key === 'string' ? [{ role: x.role, user: x.user, key: x.key }] : [])
    configAsFound = fs.existsSync(SSH_CONFIG) ? fs.readFileSync(SSH_CONFIG) : null
    useKey(ACCOUNT_ROLE, std.key)
  }
  const never = checkTarget(target.host, { file: hosts, env: process.env.REMOTE_HELPER_NEVER, githubActions: process.env.GITHUB_ACTIONS, runnerEnvironment: process.env.RUNNER_ENVIRONMENT })
  note('never-hosts', never.why === 'list' ? `${never.list.length} refused` : 'none needed: a GitHub-hosted runner checking its own sshd')
  // The model stand-in listens on this computer's loopback: the job's own sshd only.
  if (target.host !== '127.0.0.1') throw new Error('this check runs against the CI job\'s own sshd on 127.0.0.1 only')
  // The leg's row (plan section 5.8): RemoteMachines matches a bundled helper by its row's id.
  // On a Windows leg the row's bundle (the helper and its console files) is
  // made here from the job's helper build (./windows-bundle.ts).
  if (WINDOWS) {
    const bundle = await makeWindowsBundle(LEG.row.id, LEG.row, need('REMOTE_HELPER_BIN'))
    dropBundle = bundle.drop
    helper = bundle.helper
  } else {
    const bundled = await readBundledHostHelper({ manifest: need('REMOTE_HELPER_MANIFEST'), file: need('REMOTE_HELPER_BIN') }, LEG.row)
    if (!bundled.ok) throw new Error(`the helper and its manifest do not read: ${bundled.why}`)
    helper = bundled.helper
  }
  runner = nodeSshRunner(() => ssh, () => process.env)
  // As the app makes it: the Check reads Claude Code's and Codex's versions there.
  machines = new RemoteMachines({ runner, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [helper] }), inUse: () => inUse, log, reviewer: () => codexRemoteReview, claudeReviewer: () => claudeRemoteReview })
  claude = need('REMOTE_RESTART_CLAUDE')
  if (!(WINDOWS ? path.win32 : path.posix).isAbsolute(claude)) throw new Error('REMOTE_RESTART_CLAUDE is the absolute path of Claude Code on the machine')
  standIn = createModelStandIn({ onEvent: (e) => { events.push(e) } })
  const port = await standIn.listen()
  if (WINDOWS) forward = await forwardTo(port)
  const up = sshRun(ACTIONS.makeRunFolder('aicc-restart'))
  const made = ACTIONS.readRunFolder(up.out)
  if (!made || !HOST_DIR_RE.test(made.dir)) throw new Error(`the run's folder was not made on the machine (exit ${up.code})`)
  hostDir = made.dir
  const real = made.real
  // Claude Code's config folder for the tab: onboarding done, the made-up
  // key approved, the project trusted (every spelling of it), auto-update
  // off, the model stand-in named, as the paste and logind checks seed theirs.
  const project = { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true, projectOnboardingSeenCount: 1, allowedTools: [] }
  // On a Windows leg the project's every spelling: its folder as made and
  // as read back, with each separator and drive letter case.
  const spellings = [inDir('project'), real].flatMap((p) => WINDOWS ? [p, p.split('\\').join('/')].flatMap((q) => [q, q.charAt(0).toLowerCase() + q.slice(1), q.charAt(0).toUpperCase() + q.slice(1)]) : [p])
  put(inDir('config', '.claude.json'), `${JSON.stringify({
    hasCompletedOnboarding: true, lastOnboardingVersion: CLAUDE_VERSION, theme: 'dark', numStartups: 1, autoUpdates: false,
    hasAcknowledgedCostThreshold: true, customApiKeyResponses: { approved: [FAKE_KEY.slice(-20)], rejected: [] },
    projects: Object.fromEntries(spellings.map((p) => [p, project])),
  }, null, 2)}\n`)
  // On a Windows leg the stand-in's address is the account's own variable
  // (plan C11), so the session's settings do not name it.
  const env: Record<string, string> = { ...(WINDOWS ? {} : { ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}` }), ANTHROPIC_API_KEY: FAKE_KEY, DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }
  put(inDir('config', 'settings.json'), `${JSON.stringify({ env }, null, 2)}\n`)
  if (!WINDOWS) {
    const home = sshRun(ACTIONS.homeFolder).out.trim()
    if (!path.posix.isAbsolute(home)) throw new Error('the machine\'s home folder did not read')
    put(`${home}/${ENV_FILE}`, `${Object.entries(env).map(([k, v]) => `export ${k}=${quoted(v)}`).join('\n')}\n`)
  }
  const version = sshRun(ACTIONS.programVersion(claude))
  note('claude-version', version.out.trim())
  if (!version.out.includes(CLAUDE_VERSION)) throw new Error(`REMOTE_RESTART_CLAUDE is not Claude Code ${CLAUDE_VERSION}: ${version.out}`)
  // The tab's CLI: a wrapper of the run's own that logs the generation (an
  // update stood in for: what is installed when the CLI starts) and, from
  // sh, its pid, which exec keeps for the real Claude Code it runs. On a
  // Windows leg a .cmd, started under L6.2's shim rule, that logs the
  // generation and runs the real CLI (plan step L7.5.2).
  put(inDir('generation'), generationText(1))
  if (WINDOWS) {
    if (/["%&^\r\n]/.test(hostDir + claude)) throw new Error('the run\'s folder or the CLI\'s path cannot go in a .cmd')
    wrapper = inDir('claude-wrapper.cmd')
    put(wrapper, [
      '@echo off',
      `set /p aicc_gen=<"${inDir('generation')}"`,
      `>>"${inDir('generations.log')}" echo gen %aicc_gen%`,
      `"${claude}" %*`,
      '',
    ].join('\r\n'), '700')
  } else {
    wrapper = inDir('claude-wrapper')
    put(wrapper, [
      '#!/bin/sh',
      `d=${quoted(hostDir)}`,
      'echo "gen $(cat "$d/generation") $$" >> "$d/generations.log"',
      `exec ${quoted(claude)} "$@"`,
      '',
    ].join('\n'), '700')
  }
}, 180_000)

afterAll(async () => {
  for (const pty of [...tabs, ...ownTabs]) {
    try { pty.kill(); await Promise.race([pty.ended, sleep(15_000)]) } catch { /* the readings say what is left */ }
  }
  if (machine) {
    try { await machines.remove(machine.did) } catch { /* the readings say what is left */ }
  }
  if (target && HOST_DIR_RE.test(hostDir)) sshRun(ACTIONS.removeRunFolder(hostDir))
  if (target && !WINDOWS) sshRun(ACTIONS.removeFromHome(ENV_FILE))
  dropBundle?.()
  if (forward) note('account-address-connections', forward.connections())
  await forward?.close()
  await standIn?.close()
  if (configAsFound !== undefined) {
    if (configAsFound) fs.writeFileSync(SSH_CONFIG, configAsFound)
    else fs.rmSync(SSH_CONFIG, { force: true })
  }
  note('model-requests', events.filter((e) => e.ev === 'request').map(({ t, path: p, kind, run }) => ({ t, path: p, kind, run })))
  if (OUT) {
    fs.mkdirSync(OUT, { recursive: true })
    // Lane L7 part 2f: a run as another account than the standard one names its role.
    const role = ACCOUNT_ROLE === 'standard' ? '' : `-${ACCOUNT_ROLE}`
    fs.writeFileSync(path.join(OUT, `${GIT_HIDDEN ? 'restart-readings-git-hidden' : GIT_BASH_START ? 'restart-readings-git-bash' : 'restart-readings'}${role}.json`), JSON.stringify({ leg: LEG.row?.id ?? null, account: ACCOUNT_ROLE, readings, logs, shown }, null, 2))
  }
})

describe('Restart Claude Code on its machine, keeping the conversation', () => {
  it(WINDOWS ? '1. Add and Check: the card\'s versions recorded, and an SSH Persistent tab there is kept until it is ended' : '1. Add and Check: the card names the Codex version found there, and an SSH Persistent tab there is kept until it is ended', async () => {
    // On a Windows leg the config names its remote OS (plan C12): Add offers
    // a config only the helpers of the system it names (run 47619818077).
    const configs = [{ id: 'e2e-restart', label: 'Restart e2e', sessionType: 'ssh', sshConfig: { host: target.host, port: target.port, username: target.user, ...(WINDOWS ? { remoteOs: 'windows' } : {}) } }]
    const q = await machines.prepare(configs, 'e2e-restart')
    if (!q.ok) throw new Error(q.message)
    const r = await machines.add(q.token)
    note('add', r)
    expect(r.ok, JSON.stringify(r)).toBe(true)
    machine = machines.list()[0]
    expect(machine.check.ok, machine.check.detail).toBe(true)
    const view = machines.views(() => machine.helper.sha256)[0]
    note('card-versions', { claudeVersion: view.claudeVersion, codexVersion: view.codexVersion, line: machineCliVersions(view) })
    // The stand-in Codex the rc step puts on the login PATH answers 0.157.1
    // (on a Windows leg a reading: its Check reads no version from the shim).
    if (!WINDOWS) {
      expect(view.codexVersion).toBe(CODEX_VERSION)
      expect(machineCliVersions(view)).toContain(`Codex ${CODEX_VERSION}`)
    }
    const route = routeSshTab({ platform: 'win32', ssh: { host: target.host, port: target.port, username: target.user, remotePath: '~' }, shellOnly: false, machine, bundledSha256: () => machine.helper.sha256 })
    expect(route).toMatchObject({ via: 'helper', kind: 'until-ended' })
  }, 180_000)

  /** The first start's holder and CLI, each by its pid and its start time. */
  let first: { holder: HostProcess; cli: HostProcess } | undefined

  if (ONE_START) {
    // Fact F10 (plan step L7.5.3): one start of real Claude Code with Git
    // for Windows hidden, read as it goes. Asserted: Git is hidden there.
    // Lane L7 part 2b's second fix round (F10's product finding, run
    // 47622189604: "SessionStart:startup hook failed" and "UserPromptSubmit
    // hook failed", each a ParserError): Claude Code runs the session's hook
    // and status commands in PowerShell then, so a start that reaches its
    // prompt also takes a turn with no hook failure on its screen, and a
    // hook event reaches the app and names its conversation.
    // Lane L7 part 2f's fix round (the independent review's MAJOR): the same
    // start with Git for Windows there (GIT_BASH_START), so Claude Code runs
    // those commands through Git Bash, as for most Windows users; asserted:
    // Git is there. In both, SessionStart, UserPromptSubmit and Stop reach
    // the app, and the status lines that reach it are counted (a reading).
    it('F10. ' + (GIT_HIDDEN ? 'Git for Windows hidden: real Claude Code there takes a turn, and its hooks run in PowerShell with none failing' : 'Git for Windows there: real Claude Code there takes a turn, and its hooks run in Git Bash with none failing (lane L7 part 2f\'s fix round)'), async () => {
      const gitBash = `${process.env.ProgramFiles ?? 'C:\\Program Files'}\\Git\\bin\\bash.exe`
      const seen = asAdministrator(TOOLS.exists([gitBash]))
      expect(seen.status, seen.err).toBe(0)
      if (GIT_HIDDEN) expect(TOOLS.readExists(seen.out).get(gitBash), 'Git for Windows is hidden there').toBe('none')
      else expect(TOOLS.readExists(seen.out).get(gitBash), 'Git for Windows is there').toBe('file')
      inUse = 1
      const { pty, plan } = claudeTab({ resumes: false })
      let exit: number | undefined
      pty.onExit((e) => { exit = e.exitCode })
      const reading: Record<string, unknown> = { account: ACCOUNT_ROLE, home: machine.home, git: GIT_HIDDEN ? 'hidden' : 'there' }
      const run = GIT_HIDDEN ? 'restart-git-hidden-1' : 'restart-git-bash-1'
      try {
        await until('Claude Code\'s prompt, or the tab\'s end', async () => exit !== undefined || (await claudeScreen(pty)) === 'ready', 120_000, 500)
        reading.ready = exit === undefined
        if (exit === undefined) {
          try {
            await turn(pty, `p11 probe ${run}`, run, GIT_HIDDEN ? 'a turn with Git hidden' : 'a turn with Git there')
            reading.turn = 'reached the model'
          } catch (err) { reading.turn = (err as Error).message }
          try {
            await until('a hook event to name its conversation', () => conversation !== null, 60_000, 250)
          } catch (err) { reading.hookEvent = (err as Error).message }
          // Lane L7 part 2b's third fix round (the second recheck's NIT): run
          // 47634549507's screen was read while it still showed "running Stop
          // hook", so a failure of that hook alone was not on it. The screen
          // is read once the Stop hook has run: its event at the app (a Stop
          // hook that fails sends none, so at most 15 s), then no longer
          // shown running (at most 15 s; the hook's own bound is 10 s).
          try {
            await until('the Stop hook\'s event at the app', () => kindsSeen.includes('Stop'), 15_000, 250)
            reading.stopEvent = 'reached the app'
          } catch (err) { reading.stopEvent = (err as Error).message }
          try {
            await until('the Stop hook to be shown done', async () => !/running Stop hook/i.test(await screenText(pty)), 15_000, 500)
          } catch (err) { reading.stopHook = (err as Error).message }
        }
      } catch (err) {
        reading.wait = (err as Error).message
      } finally {
        reading.exit = exit ?? null
        reading.kinds = [...kindsSeen]
        reading.statusLines = statusLines
        reading.conversation = conversation
        reading.screen = await screenText(pty)
        note(GIT_HIDDEN ? 'F10-git-hidden' : 'F10-git-bash', reading)
        await pty.end().catch(() => undefined)
        inUse = 0
      }
      const shown = JSON.stringify(reading)
      expect(reading.ready, shown).toBe(true)
      expect(reading.turn, shown).toBe('reached the model')
      expect(reading.stopHook, shown).toBeUndefined()
      expect(String(reading.screen), shown).not.toMatch(/hook failed|ParserError/i)
      expect(reading.conversation, shown).not.toBeNull()
      for (const kind of ['SessionStart', 'UserPromptSubmit', 'Stop']) expect(reading.kinds, shown).toContain(kind)
      // Lane L7 part 2f: as an account whose profile folder holds an
      // apostrophe (the F10 runs as apostrophe-profile), the commands
      // PowerShell or Git Bash ran gave it in double quotes (helper-hook-commands.ts).
      if (ACCOUNT_ROLE === 'apostrophe-profile') {
        expect(machine.home, 'the profile folder holds an apostrophe').toContain("'")
        const settings = JSON.parse(plan.first.files.find((f) => f.name === 'settings.json')?.content ?? '{}') as { statusLine?: { command?: string }; hooks?: Record<string, Array<{ hooks?: Array<{ command?: string }> }>> }
        const commands = [settings.statusLine?.command ?? '', ...Object.values(settings.hooks ?? {}).flatMap((es) => es.flatMap((e) => (e.hooks ?? []).map((h) => h.command ?? '')))]
        note('F10-commands', commands)
        expect(commands.length).toBeGreaterThan(1)
        for (const c of commands) expect(c, c).toContain(`"'"`)
      }
    }, 300_000)
  } else {
  it('2. a Claude Code tab kept until it is ended: a turn reaches the model, and its hook events name its conversation', async () => {
    inUse = 1
    const { pty } = claudeTab({ resumes: false })
    await ready(pty, 'first start')
    await turn(pty, 'p11 probe restart-first-1', 'restart-first-1', 'the first turn to reach the model')
    await until('a hook event to name its conversation', () => conversation !== null, 60_000, 250)
    note('conversation', conversation)
    const holder = await holderOf()
    const gens = generations()
    note('generations-first', gens)
    expect(gens.map((g) => g.gen)).toEqual([1])
    const cli = processThere(cliOf(holder.pid, gens))
    note('processes-first', { holder, cli })
    expect(stillRuns(cli, 'claude')).toBe(true)
    // On a Windows leg the turn went by the account's own variable (C11).
    if (forward) expect(forward.connections(), 'connections to the account\'s address').toBeGreaterThan(0)
    first = { holder, cli }
  }, 300_000)

  it('3. an update stood in for, then Restart Claude Code on its machine: the session there ended, a new holder and CLI on the update, resumed by id, the earlier turn carried', async () => {
    expect(first, 'the first start').toBeDefined()
    expect(conversation, 'the conversation').toMatch(/^[0-9a-f-]{36}$/i)
    put(inDir('generation'), generationText(2))
    const old = tabs[tabs.length - 1]
    // The app's door (restartRemoteProgram) marks the tab, then its Restart kills and starts it.
    expect(old.endAtRestart()).toBe(true)
    old.kill()
    await Promise.race([old.ended, sleep(30_000)])
    await until('the earlier holder to be gone', () => !stillRuns(first!.holder, HOLDER_WORD()), 30_000, 1000)
    await until('the earlier CLI to be gone', () => !stillRuns(first!.cli, 'claude'), 30_000, 1000)
    expect(logs.some((l) => l.includes(`${SID}`) && l.includes('let go of; its session runs on until it is ended'))).toBe(false)
    const { pty, plan } = claudeTab({ resumes: true, conv: conversation!, replaceKept: true })
    if (WINDOWS) {
      // A .cmd CLI on a Windows leg: cmd.exe is argv's one entry, and the
      // CLI's arguments are on its exact line, each in double quotes
      // (session.ts windowsShimArguments; run 47622189604 read argv alone).
      const line = plan.spec.line ?? ''
      note('resume-line-tail', line.slice(line.indexOf('"--resume"')))
      expect(line).toContain(`"--resume" "${conversation}"`)
      expect(line).not.toContain('--continue')
    } else {
      const argv = plan.spec.argv
      note('resume-argv-tail', argv.slice(argv.indexOf('--resume')))
      expect(argv.slice(argv.indexOf('--resume'), argv.indexOf('--resume') + 2)).toEqual(['--resume', conversation])
      expect(argv).not.toContain('--continue')
    }
    await ready(pty, 'after the restart')
    expect(pty.attachedToKept).toBe(false)
    const holder = await holderOf(first!.holder)
    const gens = generations()
    note('generations-restart', gens)
    expect(gens.map((g) => g.gen)).toEqual([1, 2])
    const cli = processThere(cliOf(holder.pid, gens))
    note('processes-restart', { holder, cli, earlier: first })
    // Another CLI and holder by pid AND start time: a pid alone may be the
    // earlier one's, given again (run 48189873279, windows-arm64: 11208).
    expect(sameProcess(cli, first!.cli), JSON.stringify({ cli, earlier: first!.cli })).toBe(false)
    expect(stillRuns(cli, 'claude')).toBe(true)
    expect(sameProcess(holder, first!.holder), JSON.stringify({ holder, earlier: first!.holder })).toBe(false)
    // No run named in this prompt: a turn whose run is the first one's carries the earlier turn.
    await turn(pty, 'go on', 'restart-first-1', 'the first turn after the restart to carry the earlier one')
  }, 300_000)

  it('4. a start with replaceKept that still finds the session running: it is ended first and the CLI launched again, never attached to', async () => {
    const tab = tabs[tabs.length - 1]
    const before = generations()
    const holder = await holderOf()
    const cliBefore = processThere(cliOf(holder.pid, before))
    note('processes-replace', { holder, cli: cliBefore })
    // A plain Restart's kill: the kept session is let go of and runs on.
    tab.kill()
    await Promise.race([tab.ended, sleep(30_000)])
    expect(stillRuns(holder, HOLDER_WORD())).toBe(true)
    put(inDir('generation'), generationText(3))
    const { pty } = claudeTab({ resumes: true, conv: conversation!, replaceKept: true })
    await ready(pty, 'after the replace')
    expect(pty.attachedToKept).toBe(false)
    expect(logs).toContain(`[remote-helper] ${SID}: the session its CLI's Restart ended still runs on ${target.host}; it is ended first, and the CLI launched again`)
    // The new holder runs the same session, and may be given the kept one's pid.
    await until('the kept holder to be gone', () => !stillRuns(holder, HOLDER_WORD()), 30_000, 1000)
    const gens = generations()
    note('generations-replace', gens)
    expect(gens.map((g) => g.gen)).toEqual([...before.map((g) => g.gen), 3])
    expect(stillRuns(cliBefore, 'claude')).toBe(false)
    // 2.1.3-beta.42 (PARI42 PR 4, D5): a Restart on a tab with no link ends the CLI its machine kept first, so ONE holder of the session
    // runs at the end (the kept one is gone, never two side by side).
    expect((await holders()).filter((x) => x.session === SID), 'one holder of the tab\'s session after the replaced start').toHaveLength(1)
  }, 300_000)

  // 2.1.3-beta.42 (PARI42 PR 4, D4): two tabs in one folder each come back on their own conversation. Before, a restart carried on with the
  // newest conversation of the folder (`--continue`), so two tabs there swapped; the first tab's conversation is a third in this folder.
  it('4b. two tabs in one folder: each restarted on its own conversation by its own id, never the newest in the folder, with one holder each', async () => {
    const A = 'e2e-restart-two-a'
    const B = 'e2e-restart-two-b'
    const uuid = /^[0-9a-f-]{36}$/i
    inUse = 1
    let done = false
    try {
      const a = claudeTab({ resumes: false, tab: A })
      await ready(a.pty, 'two tabs: the first one\'s first start')
      await turn(a.pty, 'p11 probe restart-two-a-1', 'restart-two-a-1', 'the first of the two tabs to reach the model')
      await until('a hook event to name the first tab\'s conversation', () => conversationsByTab.has(A), 60_000, 250)
      const b = claudeTab({ resumes: false, tab: B })
      await ready(b.pty, 'two tabs: the second one\'s first start')
      await turn(b.pty, 'p11 probe restart-two-b-1', 'restart-two-b-1', 'the second of the two tabs to reach the model')
      await until('a hook event to name the second tab\'s conversation', () => conversationsByTab.has(B), 60_000, 250)
      const idA = conversationsByTab.get(A)!
      const idB = conversationsByTab.get(B)!
      note('two-tabs-conversations', { idA, idB, earlier: conversation })
      expect(idA).toMatch(uuid)
      expect(idB).toMatch(uuid)
      expect(idA, 'two tabs, two conversations').not.toBe(idB)
      expect(conversation, 'the file\'s first tab has a conversation of its own, a third in the folder').not.toBe(idA)
      expect(conversation).not.toBe(idB)
      // The second tab's turn was the later one: the newest conversation of the folder is the second tab's (or the file's first tab's
      // still running), so a restart that took the newest would put the first tab on it, and the model would see another tab's turns.
      const restart = async (tab: string, old: RemoteHelperPty, own: string, other: string, run: string): Promise<RemoteHelperPty> => {
        // The app's door marks the tab, then its Restart kills it and starts it again with the conversation it knows, never attaching.
        expect(old.endAtRestart()).toBe(true)
        old.kill()
        await Promise.race([old.ended, sleep(30_000)])
        const { pty, plan } = claudeTab({ resumes: true, conv: own, replaceKept: true, tab })
        if (WINDOWS) {
          const line = plan.spec.line ?? ''
          expect(line, `${tab}'s launch line`).toContain(`"--resume" "${own}"`)
          expect(line).not.toContain(other)
          expect(line).not.toContain('--continue')
        } else {
          const argv = plan.spec.argv
          expect(argv.slice(argv.indexOf('--resume'), argv.indexOf('--resume') + 2), `${tab}'s launch`).toEqual(['--resume', own])
          expect(argv).not.toContain(other)
          expect(argv).not.toContain('--continue')
        }
        await ready(pty, `${tab} after its restart`)
        expect(pty.attachedToKept).toBe(false)
        expect((await holders()).filter((x) => x.session === remoteSessionId(tab)), `one holder of ${tab}'s session`).toHaveLength(1)
        // Its first turn after the restart carries ITS earlier one (the model stand-in names a turn by the run its conversation began with).
        await turn(pty, 'go on', run, `${tab}'s first turn after its restart to carry its own earlier turn`)
        return pty
      }
      const a2 = await restart(A, a.pty, idA, idB, 'restart-two-a-1')
      const b2 = await restart(B, b.pty, idB, idA, 'restart-two-b-1')
      expect((await a2.end()).ok).toBe(true)
      expect((await b2.end()).ok).toBe(true)
      const left = (await holders()).filter((x) => x.session === remoteSessionId(A) || x.session === remoteSessionId(B))
      expect(left, 'no holder of the two tabs is left').toEqual([])
      done = true
    } finally {
      // A failed leg must not leave its two sessions kept on the machine for leg 5 to find.
      if (!done) for (const t of ownTabs) await t.end().catch(() => undefined)
    }
  }, 600_000)
  }

  if (WINDOWS && !ONE_START) {
    // Fact F11 (plan step L7.5.3): real Codex there, its version and its
    // first screen, through the helper as the app starts a Codex tab. On
    // windows-arm64 each step is a reading (fact F12: whether it runs
    // there): its version is noted before the launch, and a launch that is
    // refused or fails is noted as the reading, never thrown.
    it('F11. real Codex there: its version, and its first screen drawn through the helper', async () => {
      const codex = need('REMOTE_RESTART_CODEX')
      const asserted = LEG.row?.id === 'windows-x64'
      const reading: Record<string, unknown> = {}
      let pty: RemoteHelperPty | undefined
      try {
        const v = sshRun(ACTIONS.programVersion(codex))
        reading.version = v.out.trim()
        if (asserted) expect(v.out).toContain(`codex-cli ${CODEX_VERSION}`)
        const id = 'e2e-restart-codex'
        const m: RemoteMachineRecord = { ...machine, codex: { path: codex, version: CODEX_VERSION }, check: { ...machine.check, at: Date.now(), ok: true } }
        let plan: ReturnType<typeof remoteLaunchOf>
        let kind: HolderKind
        try {
          const route = routeSshTab({ platform: 'win32', ssh: { host: target.host, port: target.port, username: target.user, remotePath: inDir('project') }, shellOnly: false, machine: m, bundledSha256: () => m.helper.sha256 })
          if (route.via !== 'helper') throw new Error(`the route keeps the Codex tab off the session helper: ${route.why}`)
          kind = route.kind
          // Its config's own options, as the other live files give a tab of
          // it (run 47622189604: none given, the launch refused).
          plan = remoteLaunchOf(codexRemoteLaunch, m, { provider: 'codex', codexOptions: { model: 'e2e-model', permissionsPreset: 'standard' }, ssh: { host: target.host, port: target.port, username: target.user, remotePath: inDir('project') } }, null, () => true, remoteSessionId(id), 120, 40, false)
        } catch (err) {
          // Lane L7 part 2b's third fix round (plan step L6.3): the launch's
          // hook command takes a Windows drive path (run 47631026768 read it
          // refused on both legs), so any refusal fails on windows-x64.
          reading.launch = (err as Error).message
          if (asserted) throw err
          return
        }
        // Its hooks run the helper by its drive path, in the form PowerShell,
        // where it runs them on Windows, reads alike: from the drive letter.
        reading.launch = 'made'
        reading.hook = plan.first.args.find((a) => a.startsWith('hooks.SessionStart=')) ?? null
        if (asserted) expect(String(reading.hook)).toMatch(/command=(['"])[A-Za-z]:\/[^'"]*\/aicc-helper\.exe hook\1/)
        const term = new Terminal({ cols: 120, rows: 40, scrollback: 0, allowProposedApi: true })
        inUse = 1
        pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, kind, log })
        let exit: number | undefined
        pty.onData((x) => term.write(x))
        pty.onExit((e) => { exit = e.exitCode })
        const screen = async (): Promise<string[]> => { await new Promise<void>((r) => term.write('', r)); return readXtermScreen(term).map((l) => l.text).filter((t) => t.trim() !== '') }
        try {
          await until('Codex\'s first screen', async () => exit !== undefined || (await screen()).length >= 3, 90_000, 500)
        } catch (err) {
          if (asserted) throw err
          reading.wait = (err as Error).message
        }
        await sleep(3000)
        reading.screen = await screen()
        reading.exit = exit ?? null
        if (asserted) {
          expect(exit, JSON.stringify(reading)).toBeUndefined()
          expect((reading.screen as string[]).join('\n')).toMatch(/codex|openai|sign in|api key/i)
        }
      } finally {
        note(`F11-codex-${LEG.row?.id ?? 'leg'}`, reading)
        await pty?.end().catch(() => undefined)
        inUse = 0
      }
    }, 240_000)
  }

  it('5. End, then Remove', async () => {
    if (!ONE_START) {
      const tab = tabs[tabs.length - 1]
      const r = await tab.end()
      note('end', r)
      expect(r.ok).toBe(true)
    }
    inUse = 0
    expect((await holders()).some((s) => s.session === SID)).toBe(false)
    const removed = await machines.remove(machine.did)
    note('remove', removed)
    expect(removed.ok, JSON.stringify(removed)).toBe(true)
  }, 180_000)

  if (WINDOWS && !ONE_START && LEG.row?.id === 'windows-x64') {
    // Plan step L6.3 (lane L6's step, carried by lane L7 part 2e): real Codex
    // started through its npm shim as an account whose profile folder holds
    // a space (space-name) or a letter outside ASCII (non-ascii-profile),
    // each its own machine, Added and Removed here. The helper's drive path
    // has those runs single-quoted, so the hook entries' value is a TOML
    // multi-line literal string: the shim's cmd.exe line carries it (before,
    // a basic string's double quotes made the launch refused) and Codex
    // reads it: its first screen drawn, and it still runs. Its hooks running
    // there stays a reading: the runner has no account for Codex, so no
    // session starts and no hook fires.
    // Lane L7 part 2f: and the apostrophe-profile account, its profile
    // folder holding an apostrophe: the hook command's mark escaped with a
    // backtick, PowerShell's form, in the same multi-line literal.
    for (const role of ['space-name', 'non-ascii-profile', 'apostrophe-profile'] as const) {
      it(`L6.3. real Codex through its npm shim as ${role}: its hook value a TOML multi-line literal on cmd.exe's line, its first screen drawn`, async () => {
        const codex = need('REMOTE_RESTART_CODEX')
        const a = accounts.find((x) => x.role === role)
        if (!a) throw new Error(`the Windows hosts file names no ${role} account`)
        const reading: Record<string, unknown> = { user: a.user }
        const id = `e2e-l63-${role}`
        let own: RemoteMachines | undefined
        let did: string | undefined
        let pty: RemoteHelperPty | undefined
        let ownInUse = 0
        useKey(role, a.key)
        try {
          own = new RemoteMachines({ runner, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [helper] }), inUse: () => ownInUse, log, reviewer: () => codexRemoteReview, claudeReviewer: () => claudeRemoteReview })
          const q = await own.prepare([{ id, label: `L6.3 ${role}`, sessionType: 'ssh', sshConfig: { host: target.host, port: target.port, username: a.user, remoteOs: 'windows' } }], id)
          if (!q.ok) throw new Error(q.message)
          const added = await own.add(q.token)
          reading.add = { ok: added.ok, message: added.message }
          expect(added.ok, JSON.stringify(added)).toBe(true)
          const rec = own.list()[0]
          did = rec.did
          reading.home = rec.home
          // The case it is for: a profile folder with a space or a letter outside ASCII.
          expect(rec.home, 'the profile folder holds a space or a letter outside ASCII').toMatch(/[^\x21-\x7e]/)
          const m: RemoteMachineRecord = { ...rec, codex: { path: codex, version: CODEX_VERSION }, check: { ...rec.check, at: Date.now(), ok: true } }
          const route = routeSshTab({ platform: 'win32', ssh: { host: target.host, port: target.port, username: a.user, remotePath: '~' }, shellOnly: false, machine: m, bundledSha256: () => m.helper.sha256 })
          if (route.via !== 'helper') throw new Error(`the route keeps the Codex tab off the session helper: ${route.why}`)
          let plan: ReturnType<typeof remoteLaunchOf>
          try {
            plan = remoteLaunchOf(codexVia(role), m, { provider: 'codex', codexOptions: { model: 'e2e-model', permissionsPreset: 'standard' } }, null, () => true, remoteSessionId(id), 120, 40, false)
          } catch (err) {
            reading.launch = (err as Error).message
            throw err
          }
          reading.launch = 'made'
          reading.hook = plan.first.args.find((x) => x.startsWith('hooks.SessionStart=')) ?? null
          reading.line = plan.spec.line ?? null
          // Through the npm shim: cmd.exe's exact line.
          expect(plan.spec.argv[0]).toMatch(/\\cmd\.exe$/i)
          const term = new Terminal({ cols: 120, rows: 40, scrollback: 0, allowProposedApi: true })
          ownInUse = 1
          pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: own.installId(), runner, spec: plan.spec, plan, kind: route.kind, log })
          let exit: number | undefined
          pty.onData((x) => term.write(x))
          pty.onExit((e) => { exit = e.exitCode })
          const screen = async (): Promise<string[]> => { await new Promise<void>((r) => term.write('', r)); return readXtermScreen(term).map((l) => l.text).filter((t) => t.trim() !== '') }
          await until('Codex\'s first screen', async () => exit !== undefined || (await screen()).length >= 3, 90_000, 500)
          await sleep(3000)
          reading.screen = await screen()
          reading.exit = exit ?? null
          expect(exit, JSON.stringify(reading)).toBeUndefined()
          expect((reading.screen as string[]).join('\n')).toMatch(/codex|openai|sign in|api key/i)
          // The hook value on that line a TOML multi-line literal, with the helper's path
          // quoted runs inside; read after Codex has read it, so a value it cannot read
          // shows as its own refusal (a mutation run's toml-unreadable).
          expect(String(reading.hook)).toMatch(/command='''[A-Za-z]:\/[^"]*'[^"]*\/aicc-helper\.exe hook''',/)
          expect(String(plan.spec.line)).toContain(` "${String(reading.hook)}"`)
          if (role === 'apostrophe-profile') expect(String(reading.hook), 'the apostrophe escaped with a backtick').toContain("`'")
          await pty.end()
          pty = undefined
          ownInUse = 0
          const removed = await own.remove(did)
          did = undefined
          reading.remove = removed
          expect(removed.ok, JSON.stringify(removed)).toBe(true)
        } finally {
          note(`L63-codex-${role}`, reading)
          await pty?.end().catch(() => undefined)
          ownInUse = 0
          if (own && did) await own.remove(did).catch(() => undefined)
          const mine = accounts.find((x) => x.role === ACCOUNT_ROLE)
          if (mine) useKey(ACCOUNT_ROLE, mine.key)
        }
      }, 300_000)
    }
  }
})
