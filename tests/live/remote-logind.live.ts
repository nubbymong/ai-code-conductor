/**
 * A machine whose logind ends a login's processes when that login ends
 * (planning #489; ADR-030 probe P3 on a clean-up host: FAIL, and its
 * decided fallback): the app's own remote-helper code, under Node, against
 * the CI runner's third sshd over real ssh, with the real helper and the
 * runner's real systemd-logind.
 *
 * Where it runs: the dispatch-only `remote-helper-e2e` job of ci.yml, after
 * the sudo check. Its provisioning step gives logind a drop-in with
 * KillUserProcesses=yes (read back from logind itself), turns the account's
 * linger off, and starts an sshd on 127.0.0.1:2224 with UsePAM yes, so each
 * login there is a logind session in a scope of its own (checked by the
 * step); the job's other sshds keep UsePAM no, where no login is a logind
 * session. It is not part of any other suite (vitest.config.ts does not
 * include tests/live), and it fails, never skips, when what it needs is not
 * given:
 *   npx vitest run --config vitest.live.config.ts tests/live/remote-logind.live.ts --retry=0
 *
 * What it takes, from the environment:
 *   REMOTE_HELPER_HOSTS     the job's hosts file ({ "host": "127.0.0.1", "user": ... })
 *   REMOTE_LOGIND_PORT      the logind sshd's port
 *   REMOTE_LOGIND_CLAUDE    the absolute path of the real Claude Code 2.1.332 the
 *                           job installed (planning #489's review)
 *   REMOTE_HELPER_BIN       the static Linux helper, which Add installs
 *   REMOTE_HELPER_MANIFEST  its manifest, as for the installer
 *   REMOTE_HELPER_OUT       a folder for the readings (optional)
 *   REMOTE_HELPER_ROW, REMOTE_HELPER_ARCH, REMOTE_HELPER_RC_FILE
 *                           the leg (2.1.3-beta.29): its row of the helper table and
 *                           the host's expected answers (tests/live/host-tools.ts);
 *                           in CI each is given, on a host line none is needed for
 *                           Linux x86-64
 *
 * In order: the control (a login there is a logind session, and logind
 * ends a login's processes at its end); Add and Check (the Check reads
 * KillUserProcesses yes, the card says SSH Persistent tabs are not kept
 * there, and the route takes an SSH Persistent tab through the helper not
 * kept and every tab's holder from the anchor); P3 again (a holder the
 * one-shot hold starts there is gone once its exec ended); a Terminal only
 * tab held by the anchor: its session outlives that by 15 s and more, and
 * once the tab is closed its holder and the anchor's ssh are gone; the
 * anchor's ssh ended on this computer while the tab runs: the tab ends,
 * saying why, and logind ends its holder; (planning #489's review) a real
 * Claude Code 2.1.332 tab held by the anchor, as the app launches an SSH
 * Persistent one there (remoteLaunchOf, the away clock, anchored), on a
 * config folder of the run's own pointed at probe P11's model stand-in on
 * this computer's loopback: its prompt still reads 15 s after its start,
 * where its start's SessionStart names no conversation to resume (planning
 * #489's recheck, F4), a turn there reaches the model, and its hook events
 * name its conversation (the package's conversationOf), whose transcript is
 * then on the machine (its companion folder a reading); then its next
 * start, launched as a reconnect is (resumes, with that id: --resume <id>),
 * whose first turn reaches the model carrying the earlier one; Remove.
 *
 * What it cannot reach (each named in the job's comment): a machine whose
 * logind gave the Check no answer (the runner has loginctl and logind; that
 * route is unit tested, route-persistent.test.ts), a real Codex tab's next
 * start carrying on its conversation there (codex resume <id>: unit tested,
 * pty-manager-route-codex.test.ts), a sign-in tab there (Claude Code's own
 * sign-in needs a real account; that it is anchored is unit tested,
 * host-accounts-launch.test.ts, and an anchored holder's life is what the
 * tabs here show), the app's restore of such a tab after a quit (the
 * renderer's; unit tested), a link that drops on the network with no end on
 * either computer (its end here is ssh's own, on this computer), and a
 * macOS or Windows machine (no logind).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawnSync } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'
import { RemoteMachines, logoutCleanUp, persistentNote, type MachineStore, type RemoteMachineRecord } from '../../src/main/remote-helper/machines'
import { afterHashLine, execArgv, newNonce, nodeSshRunner, readHashLine, runScript, sshEnv, type SshRunner, type SshTarget } from '../../src/main/remote-helper/ssh-exec'
import { createRequire } from 'module'
import { RemoteHelperPty, remoteSessionId } from '../../src/main/remote-helper/session'
import { plainTerminalLaunchOf, remoteLaunchOf, type RemoteSignalDeps } from '../../src/main/remote-helper'
import { claudeRemoteConversation, claudeRemoteLaunch } from '../../src/main/providers/claude/remote-launch'
import { readClaudeScreen } from '../../src/shared/claude-screen'
import { routeSshTab } from '../../src/main/remote-helper/route'
import { holderLabel } from '../../src/main/remote-helper/scripts'
import { readListing, readRecord, type HolderRecord } from '../../src/main/session-helper/protocol'
import { readBundledLinuxHelper, type BundledLinuxHelper } from '../../src/main/remote-helper/manifest'
import { legLinuxRow, legOf } from './host-tools'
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

// planning #489's review: the real Claude Code tab and the model stand-in it is pointed at.
const req = createRequire(__filename)
interface StandInEvent { ev: string; t?: number; path?: string; kind?: string; run?: string | null }
const { createModelStandIn } = req('../../helper/probes/p11-model-stand-in.cjs') as { createModelStandIn: (o: { onEvent: (e: StandInEvent) => void }) => { listen(): Promise<number>; close(): Promise<void> } }
/** The Claude Code this check runs, and the made-up key its config approves (no secret: the stand-in takes any). */
const CLAUDE_VERSION = '2.1.332'
const FAKE_KEY = 'sk-ant-e2e-fake-key-not-real-0000000000'
/** The env file the job's rc step reads in an interactive login shell (the paste check's, gone by now). */
const ENV_FILE = '.aicc-e2e-paste-env'
/** The run's own folder on the machine, as its shape must read before anything is removed there. */
const HOST_DIR_RE = /^\/[A-Za-z0-9._/-]+\/aicc-logind\.[A-Za-z0-9]+$/
const events: StandInEvent[] = []
let standIn: { listen(): Promise<number>; close(): Promise<void> } | undefined
let claude = ''
let hostDir = ''
/** The conversation the Claude Code tab's hook events named (the package's conversationOf). */
let conversation: string | null = null
/** planning #489's recheck (F4): the conversation each SessionStart named,
 *  whatever conversationOf made of it, for the readings. */
const started: string[] = []
const claudeTabs: RemoteHelperPty[] = []

let target: SshTarget
let helper: BundledLinuxHelper
let inUse = 0
const logs: string[] = []
const log = (m: string) => { logs.push(m) }
const shown: Record<string, string> = {}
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
const OWN = 'AICC-LOGIND-E2E-OUTPUT'
function sshRun(command: string): { code: number | null; out: string } {
  const r = spawnSync('ssh', execArgv(target, { version: null }, `echo ${OWN}; ${command}`), { input: Buffer.alloc(0), env: sshEnv(process.env), timeout: 60_000 })
  const raw = String(r.stdout ?? '').replace(/\r\n/g, '\n')
  const at = raw.indexOf(`${OWN}\n`)
  return { code: r.status, out: at >= 0 ? raw.slice(at + OWN.length + 1) : '' }
}

/** Whether the holder `pid` of session `sid` runs there: by its own command line, never a pid alone. */
function holderRuns(pid: number, sid: string): boolean {
  const r = sshRun(`if tr '\\0' ' ' < /proc/${pid}/cmdline 2>/dev/null | grep -qF -- "--session ${sid} "; then echo HOLDER-RUNS; else echo HOLDER-GONE; fi`)
  if (!/HOLDER-(RUNS|GONE)/.test(r.out)) throw new Error(`the machine did not answer whether the holder runs (exit ${r.code})`)
  return r.out.includes('HOLDER-RUNS')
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

/** Whether a process of this computer runs (the anchor's ssh). */
function runsHere(pid: number): boolean {
  try { process.kill(pid, 0); return true } catch { return false }
}

/** A Terminal only tab through the helper, made by the app's own function
 *  (plainTerminalLaunchOf, which plainTerminalPty starts every such tab
 *  with), held as the route says for this machine. */
function plainTab(id: string, anchored: boolean) {
  const { spec } = plainTerminalLaunchOf(id, { remotePath: '~' }, machine, {}, 120, 30)
  const pty = new RemoteHelperPty({ appPtyId: id, machine, installId: machines.installId(), runner, spec, kind: 'away', ...(anchored ? { anchored: true } : {}), programName: 'its login shell', log })
  shown[id] = ''
  pty.onData((x) => { shown[id] += x })
  return { pty, out: () => shown[id] }
}

/** Types `line` every 3 s until `ok`. */
async function typeUntil(pty: RemoteHelperPty, line: string, what: string, ok: () => boolean, ms = 60_000): Promise<void> {
  const start = Date.now()
  let sent = 0
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    if (Date.now() - sent >= 3000) { pty.write(line); sent = Date.now() }
    await sleep(50)
  }
}

/** The holder list mode shows for `sid`, once it shows one. */
async function holderOf(sid: string): Promise<HolderRecord> {
  let found: HolderRecord | undefined
  await until(`list mode to show the holder of ${sid}`, async () => { found = (await holders()).find((s) => s.session === sid); return found !== undefined }, 30_000, 1000)
  return found!
}

const quoted = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

/** A file of the run's own written on the machine, private to the account. */
function put(file: string, text: string): void {
  const r = spawnSync('ssh', execArgv(target, { version: null }, `echo ${OWN}; umask 077; cat > ${quoted(file)} && echo PUT-OK`), { input: Buffer.from(text), env: sshEnv(process.env), timeout: 60_000 })
  if (!String(r.stdout ?? '').includes('PUT-OK')) throw new Error(`${file} was not written on the machine`)
}

/** The Claude Code tab's signals: only its hook events are read, for the conversation they name. */
const claudeSignals: RemoteSignalDeps = {
  toolsServed: () => false,
  status: () => {},
  event: (_id, e) => {
    if (e.kind === 'SessionStart' && typeof e.payload.session_id === 'string') started.push(e.payload.session_id)
    const id = claudeRemoteConversation(e.payload); if (id) conversation = id
  },
  serve: () => false,
  ended: () => {},
}

/** A Claude Code tab on the machine, launched as the app launches an SSH
 *  Persistent one there (remoteLaunchOf: its config folder, the project
 *  folder, `resumes` and the conversation as a reconnect hands them), held
 *  by the anchor with the away clock, as the route says for this machine. */
function claudeTab(id: string, resumes: boolean, conv?: string) {
  const m: RemoteMachineRecord = { ...machine, claudePath: claude, check: { ...machine.check, at: Date.now(), ok: true } }
  const plan = remoteLaunchOf(claudeRemoteLaunch, m, { ssh: { host: target.host, port: target.port, username: target.user, remotePath: `${hostDir}/project` } }, null, () => true, remoteSessionId(id), 120, 40, false, resumes, { configDir: `${hostDir}/config`, ...(conv ? { conversation: conv } : {}) })
  const pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, kind: 'away', anchored: true, signals: claudeSignals, log })
  claudeTabs.push(pty)
  shown[id] = ''
  pty.onData((x) => { shown[id] += x })
  return { pty, plan }
}

/** The tab's holder screen, as Claude Code's screen reads it ('ready': its prompt waits). */
async function claudeScreen(pty: RemoteHelperPty): Promise<string> {
  const read = pty.screenRead
  if (!read) return 'no-screen'
  try { return readClaudeScreen((await read()).lines).screen } catch { return 'no-screen' }
}

/** The holder's screen as text, for a reading. */
async function screenText(pty: RemoteHelperPty): Promise<string> {
  try { return (await pty.screenRead!()).lines.map((l) => l.text).join('\n') } catch (err) { return `(no screen read: ${(err as Error).message})` }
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
  const hosts = JSON.parse(fs.readFileSync(need('REMOTE_HELPER_HOSTS'), 'utf8')) as { host?: unknown; user?: unknown; never?: unknown }
  target = { host: String(hosts.host), port: Number(need('REMOTE_LOGIND_PORT')), user: String(hosts.user) }
  const never = checkTarget(target.host, { file: hosts, env: process.env.REMOTE_HELPER_NEVER, githubActions: process.env.GITHUB_ACTIONS, runnerEnvironment: process.env.RUNNER_ENVIRONMENT })
  note('never-hosts', never.why === 'list' ? `${never.list.length} refused` : 'none needed: a GitHub-hosted runner checking its own sshd')
  // Its logind settings and its sshd are the job's own: the job's runner only.
  if (target.host !== '127.0.0.1') throw new Error('this check runs against the CI job\'s own sshd on 127.0.0.1 only')
  // The leg's row (plan section 5.8): through the reader RemoteMachines still matches by architecture.
  const bundled = await readBundledLinuxHelper({ manifest: need('REMOTE_HELPER_MANIFEST'), file: need('REMOTE_HELPER_BIN') }, legLinuxRow(LEG))
  if (!bundled.ok) throw new Error(`the helper and its manifest do not read: ${bundled.why}`)
  helper = bundled.helper
  runner = nodeSshRunner(() => 'ssh', () => process.env)
  machines = new RemoteMachines({ runner, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [helper] }), inUse: () => inUse, log })
  // planning #489's review: the real Claude Code, its model stand-in, and a
  // config folder of the run's own on the machine (onboarding done, the
  // made-up key approved, the project trusted, the stand-in named), as the
  // paste check seeds its own.
  claude = need('REMOTE_LOGIND_CLAUDE')
  if (!path.posix.isAbsolute(claude)) throw new Error('REMOTE_LOGIND_CLAUDE is the absolute path of Claude Code on the machine')
  standIn = createModelStandIn({ onEvent: (e) => { events.push(e) } })
  const port = await standIn.listen()
  const up = sshRun('umask 077; d=$(mktemp -d "$HOME/aicc-logind.XXXXXXXX") && mkdir "$d/config" "$d/project" && cd "$d/project" && echo "$d $(pwd -P)"')
  const [dir, real] = up.out.trim().split('\n').pop()?.split(' ') ?? []
  if (!HOST_DIR_RE.test(dir ?? '')) throw new Error(`the run's folder was not made on the machine (exit ${up.code})`)
  hostDir = dir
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
  if (!version.out.includes(CLAUDE_VERSION)) throw new Error(`REMOTE_LOGIND_CLAUDE is not Claude Code ${CLAUDE_VERSION}: ${version.out}`)
}, 180_000)

afterAll(async () => {
  for (const pty of claudeTabs) {
    try { pty.kill(); await Promise.race([pty.ended, sleep(15_000)]) } catch { /* the readings say what is left */ }
  }
  if (target && HOST_DIR_RE.test(hostDir)) sshRun(`rm -rf -- ${quoted(hostDir)}`)
  if (target) sshRun(`rm -f -- "$HOME/${ENV_FILE}"`)
  await standIn?.close()
  note('model-requests', events.filter((e) => e.ev === 'request').map(({ t, path: p, kind, run }) => ({ t, path: p, kind, run })))
  if (OUT) {
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, 'logind-readings.json'), JSON.stringify({ readings, logs, shown }, null, 2))
  }
})

describe('a machine whose logind ends a login\'s processes at its end (planning #489)', () => {
  it('the control: a login there is a logind session in a scope of its own, and logind ends a login\'s processes at its end', () => {
    const r = sshRun('cat /proc/self/cgroup; echo "KUP:$(busctl get-property org.freedesktop.login1 /org/freedesktop/login1 org.freedesktop.login1.Manager KillUserProcesses)"; echo "LINGER:$(loginctl show-user "$(id -un)" -p Linger --value)"')
    note('control', r)
    expect(r.out).toMatch(/\/session-[^/\s]+\.scope\n/)
    expect(r.out).toContain('KUP:b true')
    expect(r.out).toContain('LINGER:no')
  })

  it('Add and Check: logind read as ending your processes at logout, the card says SSH Persistent tabs are not kept there, and the route holds every tab by the anchor, SSH Persistent not kept', async () => {
    const configs = [{ id: 'e2e-logind', label: 'Logind e2e', sessionType: 'ssh', sshConfig: { host: target.host, port: target.port, username: target.user } }]
    const q = await machines.prepare(configs, 'e2e-logind')
    if (!q.ok) throw new Error(q.message)
    const r = await machines.add(q.token)
    note('add', r)
    expect(r.ok, JSON.stringify(r)).toBe(true)
    machine = machines.list()[0]
    note('logind', machine.logind)
    expect(machine.check.ok, machine.check.detail).toBe(true)
    expect(machine.logind?.kill).toBe('yes')
    expect(logoutCleanUp(machine)).toBe('on')
    expect(persistentNote(machine)).toContain('SSH Persistent tabs are not kept here (no re-attach)')
    // As the app routes a tab from Windows (route.ts: the helper path is Windows only in this preview).
    const ssh = { host: target.host, port: target.port, username: target.user, remotePath: '~' }
    const route = (o: { detachable?: boolean; shellOnly?: boolean }) => routeSshTab({ platform: 'win32', switchOn: true, ssh: { ...ssh, ...(o.detachable === undefined ? {} : { detachable: o.detachable }) }, shellOnly: o.shellOnly === true, machine, bundledSha256: () => machine.helper.sha256 })
    expect(route({})).toEqual({ via: 'helper', machine, kind: 'away', anchored: true, noReattach: true })
    expect(route({ detachable: false })).toEqual({ via: 'helper', machine, kind: 'away', anchored: true })
    expect(route({ shellOnly: true })).toEqual({ via: 'helper', machine, kind: 'away', anchored: true })
  })

  it('P3 again: a holder the one-shot hold starts there is gone once its exec has ended', async () => {
    const id = 'e2e-logind-one-shot'
    const sid = remoteSessionId(id)
    const nonce = newNonce()
    const r = await runScript(runner, target, 'hold', [nonce, machine.did, machines.installId(), machine.helper.folder, machine.helper.sha256, sid, holderLabel(id), 'away'])
    expect(r.code, r.stderr).toBe(0)
    const line = afterHashLine(r.stdout, nonce).split(/\r?\n/).find((l) => l.startsWith('{'))
    const rec = line ? readRecord(JSON.parse(line), 'unix') : null
    if (!rec || rec.session !== sid) throw new Error('the hold printed no record of this session')
    const ended = Date.now()
    try {
      await until('logind to end the one-shot hold\'s holder', () => !holderRuns(rec.pid, sid), 30_000, 1000)
      note('one-shot', { pid: rec.pid, goneWithinMs: Date.now() - ended })
    } finally {
      if (holderRuns(rec.pid, sid)) sshRun(`kill -TERM ${rec.pid}`)
    }
  })

  it('a Terminal only tab held by the anchor: its session outlives that by 15 s and more, and once the tab is closed its holder and the anchor\'s ssh are gone', async () => {
    const id = 'e2e-logind-anchored'
    const sid = remoteSessionId(id)
    inUse = 1
    const tab = plainTab(id, true)
    let anchor: number | undefined
    let holder: HolderRecord | undefined
    try {
      await typeUntil(tab.pty, 'echo "UP:$((2+3))"\r', 'its login shell', () => tab.out().includes('UP:5'))
      anchor = tab.pty.anchorPid
      expect(anchor, 'the anchor\'s ssh').toBeGreaterThan(0)
      expect(runsHere(anchor!)).toBe(true)
      holder = await holderOf(sid)
      const scope = sshRun(`cat /proc/${holder.pid}/cgroup`).out.trim()
      note('anchored-holder', { pid: holder.pid, cgroup: scope })
      expect(scope).toMatch(/\/session-[^/\s]+\.scope$/)
      await sleep(15_000)
      expect(holderRuns(holder.pid, sid)).toBe(true)
      const before = tab.out().length
      await typeUntil(tab.pty, 'echo "STILL:$((3+4))"\r', 'its login shell after 15 s', () => tab.out().slice(before).includes('STILL:7'))
    } finally {
      tab.pty.kill()
      await tab.pty.ended
      inUse = 0
    }
    note('anchored-shown', tab.out())
    await until('the anchor\'s ssh to end once the tab closed', () => !runsHere(anchor!), 30_000, 200)
    expect(holderRuns(holder!.pid, sid)).toBe(false)
    expect((await holders()).some((s) => s.session === sid)).toBe(false)
    // A close the app asked for is not a lost connection.
    expect(logs.some((l) => l.startsWith(`[remote-helper] ${sid}: the connection that holds its session`))).toBe(false)
  })

  it('the anchor\'s ssh ended on this computer while the tab runs: the tab ends, saying why, and logind ends its holder there', async () => {
    const id = 'e2e-logind-lost'
    const sid = remoteSessionId(id)
    inUse = 1
    const tab = plainTab(id, true)
    let holder: HolderRecord | undefined
    try {
      await typeUntil(tab.pty, 'echo "UP:$((2+3))"\r', 'its login shell', () => tab.out().includes('UP:5'))
      holder = await holderOf(sid)
      const anchor = tab.pty.anchorPid
      expect(anchor, 'the anchor\'s ssh').toBeGreaterThan(0)
      process.kill(anchor!, 'SIGKILL')
      await until('the tab to say its session ended', () => tab.out().includes('has ended: the connection that held it there was lost'), 60_000)
      await tab.pty.ended
    } finally {
      tab.pty.kill()
      inUse = 0
    }
    note('lost-shown', tab.out())
    expect(tab.out()).toContain(`[This tab's session on ${target.host} has ended: the connection that held it there was lost`)
    expect(logs.some((l) => l.startsWith(`[remote-helper] ${sid}: the connection that holds its session on ${target.host} ended (`))).toBe(true)
    await until('logind to end the holder once its login ended', () => !holderRuns(holder!.pid, sid), 30_000, 1000)
  })

  // planning #489's review (MINOR): a real Claude Code tab there, held by
  // the anchor as an SSH Persistent tab there is (not kept), lives past P3's
  // ten seconds, and its next start carries on its conversation by its id.
  it('a Claude Code tab held by the anchor: its prompt still reads 15 s after its start, a turn reaches the model, and its hook events name its conversation', async () => {
    const id = 'e2e-logind-claude'
    const sid = remoteSessionId(id)
    inUse = 1
    const { pty } = claudeTab(id, false)
    let anchor: number | undefined
    let holder: HolderRecord | undefined
    try {
      try {
        await until('Claude Code\'s prompt on the holder\'s screen', async () => (await claudeScreen(pty)) === 'ready', 120_000, 500)
      } catch (err) {
        note('claude-start-screen', await screenText(pty))
        throw err
      }
      anchor = pty.anchorPid
      expect(anchor, 'the anchor\'s ssh').toBeGreaterThan(0)
      holder = await holderOf(sid)
      await sleep(15_000)
      expect(holderRuns(holder.pid, sid)).toBe(true)
      expect(runsHere(anchor!)).toBe(true)
      note('claude-after-15s', await screenText(pty))
      expect(await claudeScreen(pty)).toBe('ready')
      // planning #489's recheck (F4): its start's SessionStart names a
      // conversation before any transcript of it (the reading says whether
      // one was there), so it names none for a resume; a turn's event does.
      const ids = started.filter((s) => /^[0-9a-f-]{36}$/i.test(s))
      note('claude-session-start', started)
      note('claude-transcript-at-start', ids.map((s) => sshRun(`ls ${quoted(hostDir)}/config/projects/*/${s}.jsonl 2>/dev/null; echo "TRANSCRIPT:$?"`).out))
      expect(ids.length, 'its start\'s SessionStart').toBeGreaterThan(0)
      expect(conversation).toBeNull()
      await turn(pty, 'p11 probe logind-first-1', 'logind-first-1', 'the turn to reach the model')
      await until('a hook event to name its conversation', () => conversation !== null, 60_000, 250)
      note('claude-conversation', conversation)
      // The conversation it names has its transcript on the machine, which
      // `--resume <id>` reads; whether its companion folder is there too
      // (src/main/logging/companion-dir.ts) is a reading for the next step.
      await until('its transcript on the machine', () => sshRun(`ls ${quoted(hostDir)}/config/projects/*/${conversation}.jsonl`).code === 0, 30_000, 1000)
      note('claude-companion', sshRun(`ls -d ${quoted(hostDir)}/config/projects/*/${conversation} 2>/dev/null; echo "COMPANION:$?"`).out)
    } finally {
      pty.kill()
      await pty.ended
      inUse = 0
    }
    await until('the anchor\'s ssh to end once the tab closed', () => !runsHere(anchor!), 30_000, 200)
    expect(holderRuns(holder!.pid, sid)).toBe(false)
  }, 300_000)

  it('its next start carries on that conversation by its id (--resume), and its first turn reaches the model carrying the earlier one', async () => {
    expect(conversation, 'the first tab\'s conversation').toMatch(/^[0-9a-f-]{36}$/i)
    const id = 'e2e-logind-claude'
    inUse = 1
    const { pty, plan } = claudeTab(id, true, conversation!)
    const argv = plan.spec.argv
    note('claude-resume-argv-tail', argv.slice(argv.indexOf('--resume')))
    expect(argv.slice(argv.indexOf('--resume'), argv.indexOf('--resume') + 2)).toEqual(['--resume', conversation])
    expect(argv).not.toContain('--continue')
    try {
      try {
        await until('Claude Code\'s prompt on the holder\'s screen', async () => (await claudeScreen(pty)) === 'ready', 120_000, 500)
      } catch (err) {
        note('claude-resume-screen', await screenText(pty))
        throw err
      }
      // No run named in this prompt: a turn whose run is the first one's carries the earlier turn.
      await turn(pty, 'go on', 'logind-first-1', 'the first turn of the next start to carry the earlier one')
    } finally {
      pty.kill()
      await pty.ended
      inUse = 0
    }
  }, 300_000)

  it('Remove takes it away', async () => {
    const r = await machines.remove(machine.did)
    note('remove', r)
    expect(r.ok, JSON.stringify(r)).toBe(true)
  })
})
