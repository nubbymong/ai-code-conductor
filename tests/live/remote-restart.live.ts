/**
 * Restart Claude Code on its machine, keeping the conversation (planning
 * #498): the app's own remote-helper code, under Node, against the CI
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
 * machines.ts logoutCleanUp). It is not part of any other suite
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
 *      it ran are gone), a new holder and CLI run (generation 2, another
 *      pid), the launch carries `--resume <id>`, and its first turn reaches
 *      the model carrying the earlier one.
 *   4. A start with replaceKept that still finds the session running (a
 *      plain Restart let go of it, as when the earlier end is not done): it
 *      is ended first and the CLI launched again (generation 3), never
 *      attached to.
 *   5. End and Remove.
 *
 * What it cannot reach (each named in the job's comment): Claude Code's own
 * "Update installed" notice (auto-update is off here, and nothing is
 * installed; the screen rule is unit tested, claude-update-notice.test.ts),
 * a Codex tab's restart there (the same door and kill; unit tested by the
 * "Restart Codex on its machine" case of restart-program.test.ts), the
 * renderer's menu and one-click offer (unit tested,
 * remote-restart-control.test.tsx), a machine whose logind ends a
 * login's processes (its tabs are not kept, and their Restart already
 * launched the CLI again: the logind check), and a Windows machine.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawnSync } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'
import { createRequire } from 'module'
import { RemoteMachines, type MachineStore, type RemoteMachineRecord } from '../../src/main/remote-helper/machines'
import { afterHashLine, execArgv, newNonce, nodeSshRunner, readHashLine, runScript, sshEnv, type SshRunner, type SshTarget } from '../../src/main/remote-helper/ssh-exec'
import { RemoteHelperPty, remoteSessionId } from '../../src/main/remote-helper/session'
import { remoteLaunchOf, type RemoteSignalDeps } from '../../src/main/remote-helper'
import { claudeRemoteConversation, claudeRemoteLaunch } from '../../src/main/providers/claude/remote-launch'
import { claudeRemoteReview } from '../../src/main/providers/claude/remote-review'
import { codexRemoteReview } from '../../src/main/providers/codex/remote-review'
import { readClaudeScreen } from '../../src/shared/claude-screen'
import { readXtermScreen } from '../../src/shared/codex-screen'
import { Terminal } from '@xterm/headless'
import { machineCliVersions } from '../../src/shared/remote-machines'
import { routeSshTab } from '../../src/main/remote-helper/route'
import { readListing, type HolderRecord } from '../../src/main/session-helper/protocol'
import { readBundledHostHelper, type BundledHostHelper } from '../../src/main/remote-helper/manifest'
import { legOf } from './host-tools'
import { checkTarget } from './never-hosts'

const need = (name: string): string => {
  const v = process.env[name]
  if (!v) throw new Error(`${name} is not set: this check needs it (see the file's header)`)
  return v
}
/** The leg this run is on: its row of the helper table and the host's
 *  expected answers (tests/live/host-tools.ts). */
const LEG = legOf()

const OUT = process.env.REMOTE_HELPER_OUT
const readings: Record<string, unknown> = {}
const note = (k: string, v: unknown) => { readings[k] = v }

const req = createRequire(__filename)
interface StandInEvent { ev: string; t?: number; path?: string; kind?: string; run?: string | null }
const { createModelStandIn } = req('../../helper/probes/p11-model-stand-in.cjs') as { createModelStandIn: (o: { onEvent: (e: StandInEvent) => void }) => { listen(): Promise<number>; close(): Promise<void> } }
/** The Claude Code this check runs, and the made-up key its config approves (no secret: the stand-in takes any). */
const CLAUDE_VERSION = '2.1.332'
const FAKE_KEY = 'sk-ant-e2e-fake-key-not-real-0000000000'
/** The env file the job's rc step reads in an interactive login shell (the paste check's, gone by now). */
const ENV_FILE = '.aicc-e2e-paste-env'
/** The run's own folder on the machine, as its shape must read before anything is removed there. */
const HOST_DIR_RE = /^\/[A-Za-z0-9._/-]+\/aicc-restart\.[A-Za-z0-9]+$/
const TAB = 'e2e-restart-claude'
const SID = remoteSessionId(TAB)

const events: StandInEvent[] = []
let standIn: { listen(): Promise<number>; close(): Promise<void> } | undefined
let claude = ''
let wrapper = ''
let hostDir = ''
/** The conversation the tab's hook events named (the package's conversationOf). */
let conversation: string | null = null
const tabs: RemoteHelperPty[] = []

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
  const r = spawnSync('ssh', execArgv(target, { version: null }, `echo ${OWN}; ${command}`), { input: input ?? Buffer.alloc(0), env: sshEnv(process.env), timeout: 60_000 })
  const raw = String(r.stdout ?? '').split('\r\n').join('\n')
  const at = raw.indexOf(`${OWN}\n`)
  return { code: r.status, out: at >= 0 ? raw.slice(at + OWN.length + 1) : '' }
}

/** A word for a POSIX shell, single-quoted. */
const quoted = (s: string) => `'${s.split("'").join(`'"'"'`)}'`

/** A file of the run's own written on the machine, private to the account. */
function put(file: string, text: string, mode = '600'): void {
  const r = sshRun(`umask 077; cat > ${quoted(file)} && chmod ${mode} ${quoted(file)} && echo PUT-OK`, Buffer.from(text))
  if (!r.out.includes('PUT-OK')) throw new Error(`${file} was not written on the machine`)
}

/** Whether process `pid` runs there with `word` on its command line: never a pid alone. */
function runsThere(pid: number, word: string): boolean {
  const r = sshRun(`if ps -o args= -p ${pid} 2>/dev/null | grep -qF -- ${quoted(word)}; then echo PROC-RUNS; else echo PROC-GONE; fi`)
  if (!/PROC-(RUNS|GONE)/.test(r.out)) throw new Error(`the machine did not answer whether ${pid} runs (exit ${r.code})`)
  return r.out.includes('PROC-RUNS')
}

/** The helper's list mode on the machine: the holders it keeps. */
async function holders(): Promise<HolderRecord[]> {
  const nonce = newNonce()
  const r = await runScript(runner, target, 'list', [nonce, machine.did, machines.installId(), machine.helper.folder, machine.helper.sha256])
  const line = readHashLine(r.stdout, nonce)?.state === 'ok' ? afterHashLine(r.stdout, nonce).split(/\r?\n/).find((l) => l.startsWith('{')) : undefined
  const listing = line ? readListing(line, 'unix') : null
  if (!listing) throw new Error(`list mode did not answer (exit ${r.code})`)
  return listing.sessions
}

/** The holder list mode shows for the tab's session, once it shows one other than `not`. */
async function holderOf(not?: number): Promise<HolderRecord> {
  let found: HolderRecord | undefined
  await until('list mode to show the tab\'s holder', async () => { found = (await holders()).find((s) => s.session === SID && s.pid !== not); return found !== undefined }, 30_000, 1000)
  return found!
}

/** The wrapper's log: one line per CLI start, its generation and pid. */
function generations(): Array<{ gen: number; pid: number }> {
  const out = sshRun(`cat ${quoted(`${hostDir}/generations.log`)} 2>/dev/null`).out
  return out.split('\n').map((l) => /^gen (\d+) (\d+)$/.exec(l.trim())).filter((m): m is RegExpExecArray => m !== null).map((m) => ({ gen: Number(m[1]), pid: Number(m[2]) }))
}

/** The tab's signals: only its hook events are read, for the conversation they name. */
const signals: RemoteSignalDeps = {
  toolsServed: () => false,
  status: () => {},
  event: (_id, e) => { const id = claudeRemoteConversation(e.payload); if (id) conversation = id },
  serve: () => false,
  ended: () => {},
}

/** The tab, launched as the app launches an SSH Persistent one there
 *  (remoteLaunchOf: its config folder, the project folder, `resumes` and the
 *  conversation as the start after a Restart hands them), kept until it is
 *  ended, as the route says for this machine; `replaceKept` as the start
 *  after Restart Claude Code on its machine is given it. */
function claudeTab(o: { resumes: boolean; conv?: string; replaceKept?: boolean }) {
  const m: RemoteMachineRecord = { ...machine, claudePath: wrapper, check: { ...machine.check, at: Date.now(), ok: true } }
  const plan = remoteLaunchOf(claudeRemoteLaunch, m, { ssh: { host: target.host, port: target.port, username: target.user, remotePath: `${hostDir}/project` } }, null, () => true, SID, 120, 40, false, o.resumes, { configDir: `${hostDir}/config`, ...(o.conv ? { conversation: o.conv } : {}) })
  const pty = new RemoteHelperPty({ appPtyId: TAB, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, kind: 'until-ended', ...(o.replaceKept ? { replaceKept: true } : {}), signals, log })
  tabs.push(pty)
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
  const hosts = JSON.parse(fs.readFileSync(need('REMOTE_HELPER_HOSTS'), 'utf8')) as { host?: unknown; user?: unknown; port?: unknown; never?: unknown }
  target = { host: String(hosts.host), user: String(hosts.user), port: Number(hosts.port ?? 22) }
  const never = checkTarget(target.host, { file: hosts, env: process.env.REMOTE_HELPER_NEVER, githubActions: process.env.GITHUB_ACTIONS, runnerEnvironment: process.env.RUNNER_ENVIRONMENT })
  note('never-hosts', never.why === 'list' ? `${never.list.length} refused` : 'none needed: a GitHub-hosted runner checking its own sshd')
  // The model stand-in listens on this computer's loopback: the job's own sshd only.
  if (target.host !== '127.0.0.1') throw new Error('this check runs against the CI job\'s own sshd on 127.0.0.1 only')
  // The leg's row (plan section 5.8): RemoteMachines matches a bundled helper by its row's id.
  const bundled = await readBundledHostHelper({ manifest: need('REMOTE_HELPER_MANIFEST'), file: need('REMOTE_HELPER_BIN') }, LEG.row)
  if (!bundled.ok) throw new Error(`the helper and its manifest do not read: ${bundled.why}`)
  helper = bundled.helper
  runner = nodeSshRunner(() => 'ssh', () => process.env)
  // As the app makes it: the Check reads Claude Code's and Codex's versions there.
  machines = new RemoteMachines({ runner, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [helper] }), inUse: () => inUse, log, reviewer: () => codexRemoteReview, claudeReviewer: () => claudeRemoteReview })
  claude = need('REMOTE_RESTART_CLAUDE')
  if (!path.posix.isAbsolute(claude)) throw new Error('REMOTE_RESTART_CLAUDE is the absolute path of Claude Code on the machine')
  standIn = createModelStandIn({ onEvent: (e) => { events.push(e) } })
  const port = await standIn.listen()
  const up = sshRun('umask 077; d=$(mktemp -d "$HOME/aicc-restart.XXXXXXXX") && mkdir "$d/config" "$d/project" && cd "$d/project" && echo "$d $(pwd -P)"')
  const [dir, real] = up.out.trim().split('\n').pop()?.split(' ') ?? []
  if (!HOST_DIR_RE.test(dir ?? '')) throw new Error(`the run's folder was not made on the machine (exit ${up.code})`)
  hostDir = dir
  // Claude Code's config folder for the tab: onboarding done, the made-up
  // key approved, the project trusted (every spelling of it), auto-update
  // off, the model stand-in named, as the paste and logind checks seed theirs.
  const project = { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true, projectOnboardingSeenCount: 1, allowedTools: [] }
  put(`${hostDir}/config/.claude.json`, `${JSON.stringify({
    hasCompletedOnboarding: true, lastOnboardingVersion: CLAUDE_VERSION, theme: 'dark', numStartups: 1, autoUpdates: false,
    hasAcknowledgedCostThreshold: true, customApiKeyResponses: { approved: [FAKE_KEY.slice(-20)], rejected: [] },
    projects: { [`${hostDir}/project`]: project, [real ?? `${hostDir}/project`]: project },
  }, null, 2)}\n`)
  const env = { ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ANTHROPIC_API_KEY: FAKE_KEY, DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }
  put(`${hostDir}/config/settings.json`, `${JSON.stringify({ env }, null, 2)}\n`)
  const home = sshRun('printf %s "$HOME"').out.trim()
  if (!path.posix.isAbsolute(home)) throw new Error('the machine\'s home folder did not read')
  put(`${home}/${ENV_FILE}`, `${Object.entries(env).map(([k, v]) => `export ${k}=${quoted(v)}`).join('\n')}\n`)
  const version = sshRun(`${quoted(claude)} --version`)
  note('claude-version', version.out.trim())
  if (!version.out.includes(CLAUDE_VERSION)) throw new Error(`REMOTE_RESTART_CLAUDE is not Claude Code ${CLAUDE_VERSION}: ${version.out}`)
  // The tab's CLI: a wrapper of the run's own that logs the generation (an
  // update stood in for: what is installed when the CLI starts) and its pid,
  // which exec keeps for the real Claude Code it runs.
  put(`${hostDir}/generation`, '1\n')
  wrapper = `${hostDir}/claude-wrapper`
  put(wrapper, [
    '#!/bin/sh',
    `d=${quoted(hostDir)}`,
    'echo "gen $(cat "$d/generation") $$" >> "$d/generations.log"',
    `exec ${quoted(claude)} "$@"`,
    '',
  ].join('\n'), '700')
}, 180_000)

afterAll(async () => {
  for (const pty of tabs) {
    try { pty.kill(); await Promise.race([pty.ended, sleep(15_000)]) } catch { /* the readings say what is left */ }
  }
  if (machine) {
    try { await machines.remove(machine.did) } catch { /* the readings say what is left */ }
  }
  if (target && HOST_DIR_RE.test(hostDir)) sshRun(`rm -rf -- ${quoted(hostDir)}`)
  if (target) sshRun(`rm -f -- "$HOME/${ENV_FILE}"`)
  await standIn?.close()
  note('model-requests', events.filter((e) => e.ev === 'request').map(({ t, path: p, kind, run }) => ({ t, path: p, kind, run })))
  if (OUT) {
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, 'restart-readings.json'), JSON.stringify({ readings, logs, shown }, null, 2))
  }
})

describe('Restart Claude Code on its machine, keeping the conversation (planning #498)', () => {
  it('1. Add and Check: the card names the Codex version found there, and an SSH Persistent tab there is kept until it is ended', async () => {
    const configs = [{ id: 'e2e-restart', label: 'Restart e2e', sessionType: 'ssh', sshConfig: { host: target.host, port: target.port, username: target.user } }]
    const q = await machines.prepare(configs, 'e2e-restart')
    if (!q.ok) throw new Error(q.message)
    const r = await machines.add(q.token)
    note('add', r)
    expect(r.ok, JSON.stringify(r)).toBe(true)
    machine = machines.list()[0]
    expect(machine.check.ok, machine.check.detail).toBe(true)
    const view = machines.views(() => machine.helper.sha256)[0]
    note('card-versions', { claudeVersion: view.claudeVersion, codexVersion: view.codexVersion, line: machineCliVersions(view) })
    // The stand-in Codex the rc step puts on the login PATH answers 0.157.1.
    expect(view.codexVersion).toBe('0.157.1')
    expect(machineCliVersions(view)).toContain('Codex 0.157.1')
    const route = routeSshTab({ platform: 'win32', switchOn: true, ssh: { host: target.host, port: target.port, username: target.user, remotePath: '~' }, shellOnly: false, machine, bundledSha256: () => machine.helper.sha256 })
    expect(route).toMatchObject({ via: 'helper', kind: 'until-ended' })
  }, 180_000)

  let first: { holder: HolderRecord; cli: number } | undefined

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
    expect(runsThere(gens[0].pid, 'claude')).toBe(true)
    first = { holder, cli: gens[0].pid }
  }, 300_000)

  it('3. an update stood in for, then Restart Claude Code on its machine: the session there ended, a new holder and CLI on the update, resumed by id, the earlier turn carried', async () => {
    expect(first, 'the first start').toBeDefined()
    expect(conversation, 'the conversation').toMatch(/^[0-9a-f-]{36}$/i)
    put(`${hostDir}/generation`, '2\n')
    const old = tabs[tabs.length - 1]
    // The app's door (restartRemoteProgram) marks the tab, then its Restart kills and starts it.
    expect(old.endAtRestart()).toBe(true)
    old.kill()
    await Promise.race([old.ended, sleep(30_000)])
    await until('the earlier holder to be gone', () => !runsThere(first!.holder.pid, `--session ${SID}`), 30_000, 1000)
    await until('the earlier CLI to be gone', () => !runsThere(first!.cli, 'claude'), 30_000, 1000)
    expect(logs.some((l) => l.includes(`${SID}`) && l.includes('let go of; its session runs on until it is ended'))).toBe(false)
    const { pty, plan } = claudeTab({ resumes: true, conv: conversation!, replaceKept: true })
    const argv = plan.spec.argv
    note('resume-argv-tail', argv.slice(argv.indexOf('--resume')))
    expect(argv.slice(argv.indexOf('--resume'), argv.indexOf('--resume') + 2)).toEqual(['--resume', conversation])
    expect(argv).not.toContain('--continue')
    await ready(pty, 'after the restart')
    expect(pty.attachedToKept).toBe(false)
    const holder = await holderOf(first!.holder.pid)
    const gens = generations()
    note('generations-restart', gens)
    expect(gens.map((g) => g.gen)).toEqual([1, 2])
    expect(gens[1].pid).not.toBe(first!.cli)
    expect(runsThere(gens[1].pid, 'claude')).toBe(true)
    expect(holder.pid).not.toBe(first!.holder.pid)
    // No run named in this prompt: a turn whose run is the first one's carries the earlier turn.
    await turn(pty, 'go on', 'restart-first-1', 'the first turn after the restart to carry the earlier one')
  }, 300_000)

  it('4. a start with replaceKept that still finds the session running: it is ended first and the CLI launched again, never attached to', async () => {
    const tab = tabs[tabs.length - 1]
    const before = generations()
    const holder = await holderOf()
    // A plain Restart's kill: the kept session is let go of and runs on.
    tab.kill()
    await Promise.race([tab.ended, sleep(30_000)])
    expect(runsThere(holder.pid, `--session ${SID}`)).toBe(true)
    put(`${hostDir}/generation`, '3\n')
    const { pty } = claudeTab({ resumes: true, conv: conversation!, replaceKept: true })
    await ready(pty, 'after the replace')
    expect(pty.attachedToKept).toBe(false)
    expect(logs).toContain(`[remote-helper] ${SID}: the session its CLI's Restart ended still runs on ${target.host}; it is ended first, and the CLI launched again`)
    await until('the kept holder to be gone', () => !runsThere(holder.pid, `--session ${SID}`), 30_000, 1000)
    const gens = generations()
    note('generations-replace', gens)
    expect(gens.map((g) => g.gen)).toEqual([...before.map((g) => g.gen), 3])
    expect(runsThere(before[before.length - 1].pid, 'claude')).toBe(false)
  }, 300_000)

  it('5. End, then Remove', async () => {
    const tab = tabs[tabs.length - 1]
    const r = await tab.end()
    note('end', r)
    expect(r.ok).toBe(true)
    inUse = 0
    expect((await holders()).some((s) => s.session === SID)).toBe(false)
    const removed = await machines.remove(machine.did)
    note('remove', removed)
    expect(removed.ok, JSON.stringify(removed)).toBe(true)
  }, 180_000)
})
