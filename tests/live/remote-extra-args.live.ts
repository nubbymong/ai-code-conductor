/**
 * A Claude Code session's extra CLI arguments on its machine (aicc_planning
 * #544 part 2, 2.1.3-beta.31 lane L16.6): the app's own remote-helper code,
 * under Node, against the CI runner's key sshd over real ssh, with the real
 * helper and REAL Claude Code 2.1.332, pointed at probe P11's model stand-in
 * on this computer's loopback (as tests/live/remote-restart.live.ts runs it).
 *
 * Where it runs: the dispatch-only remote helper e2e jobs of ci.yml, after
 * the restart check (never beside it: both use the account's ~/.aicc and the
 * env file the rc step reads), on every entry that installs Claude Code
 * 2.1.332: the Linux legs, the macos-arm64 entry and the two Windows legs.
 * On a Windows leg as the hosts file's standard account (its key named in
 * this computer's ssh config for the run, put back after), the model
 * stand-in's address the account's own variable (ACCOUNT_BASE_URL below,
 * forwarded here to the stand-in's port), as the restart check does it. It
 * is not part of any other suite (vitest.config.ts does not include
 * tests/live), and it fails, never skips, when what it needs is not given:
 *   npx vitest run --config vitest.live.config.ts tests/live/remote-extra-args.live.ts --retry=0
 *
 * What it takes, from the environment (no secret anywhere):
 *   REMOTE_HELPER_HOSTS        the job's hosts file (the key sshd)
 *   REMOTE_EXTRA_ARGS_CLAUDE   the absolute path of the real Claude Code 2.1.332 the job installed
 *   REMOTE_HELPER_BIN          the leg's helper, which Add installs
 *   REMOTE_HELPER_MANIFEST     its manifest, as for the installer (not on a Windows leg)
 *   REMOTE_HELPER_NEVER        hosts to refuse, beside the hosts file's "never" (./never-hosts.ts)
 *   REMOTE_HELPER_OUT          a folder for the readings (optional)
 *   REMOTE_HELPER_ROW, REMOTE_HELPER_ARCH, REMOTE_HELPER_RC_FILE
 *                              the leg: its row of the helper table and the host's
 *                              expected answers (tests/live/host-tools.ts)
 *
 * In order:
 *   1. Add and Check.
 *   2. On every system: the owner's form, `--dangerously-load-development-channels
 *      server:<name>`, in a session's extra CLI arguments. The rule takes it
 *      (src/shared/extra-args.ts), the launch gives it last, and the CLI's
 *      wrapper (a script of the run's own that logs what it was handed, then
 *      runs the real Claude Code) got the two words. Claude Code starts and
 *      does not refuse the option. When it shows its development channels
 *      warning, the holder's screen reads it as a question of its own
 *      (blocked, by its words), and the app's prompt door types nothing into
 *      it (prompt-on-screen; nothing written, the warning still there, no
 *      turn at the model); the user's own Enter chooses "I am using this for
 *      local development", and its prompt comes up. Whether 2.1.332 shows the
 *      warning at all is its own rule: only while its channels rollout is on
 *      for the account, which a made-up key against a stand-in model cannot
 *      be sure of. The check asks for it (the config's cached rollout value,
 *      as Claude Code saves one it fetched) and records `warning: shown` or
 *      `not-shown`; both are asserted as above or as a start straight to the
 *      prompt. Then a prompt typed by the app's door reaches the model.
 *   3. On linux-x64: each option the table allows, in its own start, in the
 *      form the rule takes (a full path, an agent defined in the session's
 *      config folder, a plugin folder of the run's own): the wrapper got the
 *      words last, and Claude Code shows its prompt, or a question of its own
 *      (recorded), never refuses the option or exits.
 *   4. Remove.
 *
 * What it cannot reach: a channel server that relays messages (a channel is
 * an MCP server of the user's own; none is configured, so the reading names
 * what Claude Code showed for the one named), and the renderer's marks (the
 * tab's channel mark is tests/e2e/remote-app-machine.spec.ts row E16).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawnSync } from 'child_process'
import * as fs from 'fs'
import * as net from 'net'
import * as os from 'os'
import * as path from 'path'
import { createRequire } from 'module'
import { Terminal } from '@xterm/headless'
import { RemoteMachines, type MachineStore, type RemoteMachineRecord } from '../../src/main/remote-helper/machines'
import { execArgv, nodeSshRunner, sshEnv, type SshRunner, type SshTarget } from '../../src/main/remote-helper/ssh-exec'
import { RemoteHelperPty, remoteSessionId } from '../../src/main/remote-helper/session'
import { remoteLaunchOf, type RemoteSignalDeps } from '../../src/main/remote-helper'
import { claudeRemoteLaunch } from '../../src/main/providers/claude/remote-launch'
import { CLAUDE_RUN_SCREEN } from '../../src/main/providers/claude/run-screen'
import { readBundledHostHelper, type BundledHostHelper } from '../../src/main/remote-helper/manifest'
import type { HeldScreenRows, RunScreenTyping } from '../../src/main/providers/types'
import { readClaudeScreenWhy, type ScreenRow } from '../../src/shared/claude-screen'
import { CLAUDE_ARG_TABLE, claudeExtraArgsProblem } from '../../src/shared/extra-args'
import { hostActions, legOf } from './host-tools'
import { checkTarget } from './never-hosts'
import { makeWindowsBundle } from './windows-bundle'

const need = (name: string): string => {
  const v = process.env[name]
  if (!v) throw new Error(`${name} is not set: this check needs it (see the file's header)`)
  return v
}
const LEG = legOf()
const ACTIONS = hostActions(LEG)
const WINDOWS = LEG.os === 'Windows'
/** The allowed options run on this leg only (plan step L16.6). */
const ALL_OPTIONS = LEG.row.id === 'linux-x64'
/** As the restart check: the model stand-in's address as the job's accounts step sets it on a Windows leg. */
const ACCOUNT_BASE_URL = 'http://127.0.0.1:47821'
const CLAUDE_VERSION = '2.1.332'
const FAKE_KEY = 'sk-ant-e2e-fake-key-not-real-0000000000'
/** The env file the job's rc step reads in an interactive login shell (the restart check's, gone by now). */
const ENV_FILE = '.aicc-e2e-paste-env'
const HOST_DIR_RE = WINDOWS ? /^[A-Za-z]:\\[^"%&^<>|*?\r\n]+\\aicc-extra-args\.[A-Za-z0-9]+$/ : /^\/[A-Za-z0-9._/-]+\/aicc-extra-args\.[A-Za-z0-9]+$/

/** The owner's form (aicc_planning #544): a development channel, by its server's name. */
const DEV_OPTION = '--dangerously-load-development-channels'
const CHANNEL = 'server:aicc-e2e-channel'
const OWNER_FORM = `${DEV_OPTION} ${CHANNEL}`
/** Claude Code 2.1.332's warning before such a session (its DevChannelsDialog), by its title and its confirm option. */
const WARNING_TITLE = 'WARNING: Loading development channels'
const WARNING_CONFIRM = 'I am using this for local development'
/** What Claude Code prints for an option it does not know, or a value it refuses, before it exits. */
const REFUSED_RE = /unknown option|error: option|invalid (?:value|argument)/i

const OUT = process.env.REMOTE_HELPER_OUT
const readings: Record<string, unknown> = {}
const note = (k: string, v: unknown) => { readings[k] = v }

const req = createRequire(__filename)
interface StandInEvent { ev: string; t?: number; path?: string; kind?: string; run?: string | null }
const { createModelStandIn } = req('../../helper/probes/p11-model-stand-in.cjs') as { createModelStandIn: (o: { onEvent: (e: StandInEvent) => void }) => { listen(): Promise<number>; close(): Promise<void> } }

const events: StandInEvent[] = []
let standIn: { listen(): Promise<number>; close(): Promise<void> } | undefined
let claude = ''
let wrapper = ''
let hostDir = ''
let ssh = 'ssh'
let forward: { close(): Promise<void> } | undefined
const SSH_CONFIG = path.join(os.homedir(), '.ssh', 'config')
let configAsFound: Buffer | null | undefined
let dropBundle: (() => void) | undefined
let target: SshTarget
let helper: BundledHostHelper
let runner: SshRunner
let machines: RemoteMachines
let machine: RemoteMachineRecord | undefined
let inUse = 0
const logs: string[] = []
const log = (m: string) => { logs.push(m) }
const tabs: RemoteHelperPty[] = []
const shown: Record<string, string> = {}

function memoryStore(): MachineStore {
  let v: unknown = null
  return { read: () => v, write: (x) => { v = JSON.parse(JSON.stringify(x)) } }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

async function until(what: string, ok: () => boolean | Promise<boolean>, ms = 60_000, every = 250): Promise<void> {
  const start = Date.now()
  while (!(await ok())) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await sleep(every)
  }
}

const OWN = 'AICC-EXTRA-ARGS-E2E-OUTPUT'
function sshRun(command: string, input?: Buffer): { code: number | null; out: string } {
  const r = spawnSync(ssh, execArgv(target, { version: null }, ACTIONS.framed(OWN, command)), { input: input ?? Buffer.alloc(0), env: sshEnv(process.env), timeout: 60_000, windowsHide: true })
  return { code: r.status, out: ACTIONS.output(OWN, String(r.stdout ?? '')) }
}

const quoted = (s: string) => ACTIONS.quoted(s)
const inDir = (...names: string[]): string => [hostDir, ...names].join(WINDOWS ? '\\' : '/')

function put(file: string, text: string, mode = '600'): void {
  const p = ACTIONS.putFile(file, mode, text)
  const r = sshRun(p.command, p.input)
  if (!ACTIONS.wroteFile(r.out)) throw new Error(`${file} was not written on the machine`)
}

/** On a Windows leg: ACCOUNT_BASE_URL's port on this computer's loopback, each connection piped to the stand-in's own port. */
function forwardTo(port: number): Promise<{ close(): Promise<void> }> {
  const open = new Set<net.Socket>()
  const server = net.createServer((a) => {
    const b = net.connect(port, '127.0.0.1')
    open.add(a)
    open.add(b)
    const end = () => { a.destroy(); b.destroy(); open.delete(a); open.delete(b) }
    for (const s of [a, b]) { s.on('error', end); s.on('close', end) }
    a.pipe(b)
    b.pipe(a)
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(Number(new URL(ACCOUNT_BASE_URL).port), '127.0.0.1', () => resolve({
      close: () => new Promise<void>((done) => { for (const s of open) s.destroy(); server.close(() => done()) }),
    }))
  })
}

/** The words the wrapper logged for each start, in order: one line per start. */
function wrapperLines(): string[] {
  return sshRun(ACTIONS.readFile(inDir('argv.log'))).out.split('\n').map((l) => l.trim()).filter((l) => l !== '')
}

/** What the wrapper's line for a start shows of `words`: on a POSIX host each
 *  argument in brackets, so where one ends shows; on a Windows host the .cmd's
 *  %* (the line as handed, words joined by spaces) in brackets. */
function wrapperShows(words: readonly string[]): string {
  return WINDOWS ? ` ${words.join(' ')}]` : words.map((w) => `[${w}]`).join('')
}

/** A tab's drawn output: rows as Claude Code's screen reading takes them (a dim cell as a space in `typed`). */
function drawnRows(term: Terminal): ScreenRow[] {
  const buf = term.buffer.active
  const rows: ScreenRow[] = []
  for (let y = buf.baseY; y < buf.baseY + term.rows; y++) {
    const line = buf.getLine(y)
    let text = ''
    let typed = ''
    for (let x = 0; line && x < term.cols; x++) {
      const cell = line.getCell(x)
      if (!cell) break
      if (cell.getWidth() === 0) continue
      const ch = cell.getChars() || ' '
      text += ch
      typed += cell.isDim() ? ' '.repeat(ch.length) : ch
    }
    rows.push({ text: text.replace(/\s+$/, ''), typed: typed.replace(/\s+$/, '') })
  }
  return rows
}

interface Started {
  readonly pty: RemoteHelperPty
  readonly args: readonly string[]
  exit?: number
  readonly typed: string[]
  readonly term: Terminal
}

/** No signal of the tab is read here. */
const signals: RemoteSignalDeps = { toolsServed: () => false, status: () => {}, event: () => {}, serve: () => false, ended: () => {} }

/** A Claude Code tab with `extraArgs`, launched as the app launches an SSH
 *  Persistent one there (remoteLaunchOf), its CLI the run's wrapper. */
function startTab(name: string, extraArgs: string): Started {
  if (!machine) throw new Error('no machine was added')
  const m: RemoteMachineRecord = { ...machine, claudePath: wrapper, check: { ...machine.check, at: Date.now(), ok: true } }
  const sid = remoteSessionId(`e2e-extra-args-${name}`)
  const plan = remoteLaunchOf(claudeRemoteLaunch, m, { ssh: { host: target.host, port: target.port, username: target.user, remotePath: inDir('project') }, extraArgs }, null, () => true, sid, 120, 40, false, false, { configDir: inDir('config') })
  const pty = new RemoteHelperPty({ appPtyId: `e2e-extra-args-${name}`, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, kind: 'until-ended', signals, log })
  const term = new Terminal({ cols: 120, rows: 40, scrollback: 0, allowProposedApi: true })
  const s: Started = { pty, args: plan.first.args, typed: [], term }
  shown[name] = ''
  pty.onData((x) => { shown[name] += x; term.write(x) })
  pty.onExit((e) => { s.exit = e.exitCode })
  tabs.push(pty)
  inUse = tabs.length
  return s
}

/** The tab's holder screen where its connection reads one, else its own output drawn. */
async function screenOf(s: Started): Promise<HeldScreenRows> {
  const read = s.pty.screenRead
  if (read) {
    try { return await read() } catch { /* drawn below */ }
  }
  await new Promise<void>((r) => s.term.write('', r))
  return { cols: s.term.cols, rows: s.term.rows, cut: false, title: null, lines: drawnRows(s.term) }
}
const screenText = async (s: Started): Promise<string> => (await screenOf(s)).lines.map((l) => l.text).join('\n')

/** The app's typing into the tab, as the session-input door hands it to the run screen, each write recorded. */
function typingOf(s: Started): RunScreenTyping {
  return {
    leave: '',
    wholeWrites: true,
    live: () => s.exit === undefined,
    write: (data) => { s.typed.push(data); s.pty.write(data) },
    settled: (_data, delayMs) => sleep(delayMs),
    heldScreen: () => screenOf(s),
  }
}
const PROMPT_OPTS = { readyWaitMs: 0, maxCodePoints: 4000, enterDelayMs: 700 }

/** Waits for Claude Code's first screen: its prompt, a question of its own, or its end. */
async function firstScreen(s: Started, what: string): Promise<{ screen: string; why: string | null; text: string }> {
  let r = { screen: 'none', why: null as string | null, text: '' }
  try {
    await until(`${what}: Claude Code's prompt or a question of its own, or its end`, async () => {
      if (s.exit !== undefined) return true
      const rows = await screenOf(s)
      const read = readClaudeScreenWhy(rows.lines)
      r = { screen: read.screen, why: read.why ?? null, text: rows.lines.map((l) => l.text).join('\n') }
      return read.screen === 'ready' || read.screen === 'blocked' || r.text.includes(WARNING_TITLE)
    }, 120_000, 500)
  } finally {
    note(`${what}-first-screen`, { ...r, exit: s.exit ?? null })
  }
  return r
}

async function endTab(s: Started): Promise<void> {
  try { s.pty.kill(); await Promise.race([s.pty.ended, sleep(15_000)]) } catch { /* the readings say what is left */ }
}

beforeAll(async () => {
  const hosts = JSON.parse(fs.readFileSync(need('REMOTE_HELPER_HOSTS'), 'utf8')) as { host?: unknown; user?: unknown; port?: unknown; never?: unknown; ssh?: unknown; accounts?: Array<{ role?: unknown; user?: unknown; key?: unknown }> }
  const std = WINDOWS ? (hosts.accounts ?? []).find((x) => x.role === 'standard') : undefined
  if (WINDOWS && (!std || typeof std.user !== 'string' || typeof std.key !== 'string')) throw new Error('the Windows hosts file names no standard account')
  target = { host: String(hosts.host), user: std ? String(std.user) : String(hosts.user), port: Number(hosts.port ?? 22) }
  if (std) {
    if (typeof hosts.ssh === 'string' && hosts.ssh) ssh = hosts.ssh
    configAsFound = fs.existsSync(SSH_CONFIG) ? fs.readFileSync(SSH_CONFIG) : null
    const key = String(std.key).split('\\').join('/')
    if (/["\r\n]/.test(key)) throw new Error('the key file\'s path cannot go in an ssh config')
    fs.writeFileSync(SSH_CONFIG, `# tests/live/remote-extra-args.live.ts: the standard account's key, for the app's own ssh\nHost ${target.host}\n  IdentityFile "${key}"\n  IdentitiesOnly yes\n`)
  }
  const never = checkTarget(target.host, { file: hosts, env: process.env.REMOTE_HELPER_NEVER, githubActions: process.env.GITHUB_ACTIONS, runnerEnvironment: process.env.RUNNER_ENVIRONMENT })
  note('never-hosts', never.why === 'list' ? `${never.list.length} refused` : 'none needed: a GitHub-hosted runner checking its own sshd')
  if (target.host !== '127.0.0.1') throw new Error('this check runs against the CI job\'s own sshd on 127.0.0.1 only')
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
  machines = new RemoteMachines({ runner, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [helper] }), inUse: () => inUse, log })
  claude = need('REMOTE_EXTRA_ARGS_CLAUDE')
  if (!(WINDOWS ? path.win32 : path.posix).isAbsolute(claude)) throw new Error('REMOTE_EXTRA_ARGS_CLAUDE is the absolute path of Claude Code on the machine')
  standIn = createModelStandIn({ onEvent: (e) => { events.push(e) } })
  const port = await standIn.listen()
  if (WINDOWS) forward = await forwardTo(port)
  const up = sshRun(ACTIONS.makeRunFolder('aicc-extra-args'))
  const made = ACTIONS.readRunFolder(up.out)
  if (!made || !HOST_DIR_RE.test(made.dir)) throw new Error(`the run's folder was not made on the machine (exit ${up.code})`)
  hostDir = made.dir
  // Claude Code's config folder for the tabs, as the restart check seeds
  // its own: onboarding done, the made-up key approved, the project trusted
  // (every spelling of it), auto-update off. And the channels rollout's
  // value as Claude Code saves one it fetched, so its warning can show.
  const project = { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true, projectOnboardingSeenCount: 1, allowedTools: [] }
  const spellings = [inDir('project'), made.real].flatMap((p) => WINDOWS ? [p, p.split('\\').join('/')].flatMap((q) => [q, q.charAt(0).toLowerCase() + q.slice(1), q.charAt(0).toUpperCase() + q.slice(1)]) : [p])
  const rollout = { tengu_harbor: true }
  put(inDir('config', '.claude.json'), `${JSON.stringify({
    hasCompletedOnboarding: true, lastOnboardingVersion: CLAUDE_VERSION, theme: 'dark', numStartups: 1, autoUpdates: false,
    hasAcknowledgedCostThreshold: true, customApiKeyResponses: { approved: [FAKE_KEY.slice(-20)], rejected: [] },
    cachedGrowthBookFeatures: rollout, cachedFeatureFlags: rollout, cachedGrowthBookFeaturesAt: Date.now(), cachedFeatureFlagsAt: Date.now(),
    projects: Object.fromEntries(spellings.map((p) => [p, project])),
  }, null, 2)}\n`)
  const env: Record<string, string> = { ...(WINDOWS ? {} : { ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}` }), ANTHROPIC_API_KEY: FAKE_KEY, DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }
  put(inDir('config', 'settings.json'), `${JSON.stringify({ env }, null, 2)}\n`)
  if (!WINDOWS) {
    const home = sshRun(ACTIONS.homeFolder).out.trim()
    if (!path.posix.isAbsolute(home)) throw new Error('the machine\'s home folder did not read')
    put(`${home}/${ENV_FILE}`, `${Object.entries(env).map(([k, v]) => `export ${k}=${quoted(v)}`).join('\n')}\n`)
  }
  const version = sshRun(ACTIONS.programVersion(claude))
  note('claude-version', version.out.trim())
  if (!version.out.includes(CLAUDE_VERSION)) throw new Error(`REMOTE_EXTRA_ARGS_CLAUDE is not Claude Code ${CLAUDE_VERSION}: ${version.out}`)
  // The tab's CLI: a wrapper of the run's own that logs what it was handed, one line per start, then runs the real Claude Code.
  if (WINDOWS) {
    if (/["%&^\r\n]/.test(hostDir + claude)) throw new Error('the run\'s folder or the CLI\'s path cannot go in a .cmd')
    wrapper = inDir('claude-wrapper.cmd')
    put(wrapper, ['@echo off', `>>"${inDir('argv.log')}" echo [%*]`, `"${claude}" %*`, ''].join('\r\n'), '700')
  } else {
    wrapper = inDir('claude-wrapper')
    put(wrapper, ['#!/bin/sh', `d=${quoted(hostDir)}`, 'printf \'[%s]\' "$@" >> "$d/argv.log"', 'printf \'\\n\' >> "$d/argv.log"', `exec ${quoted(claude)} "$@"`, ''].join('\n'), '700')
  }
}, 180_000)

afterAll(async () => {
  for (const pty of tabs) {
    try { pty.kill(); await Promise.race([pty.ended, sleep(15_000)]) } catch { /* the readings say what is left */ }
  }
  inUse = 0
  if (machine) {
    try { await machines.remove(machine.did) } catch { /* the readings say what is left */ }
  }
  if (target && HOST_DIR_RE.test(hostDir)) sshRun(ACTIONS.removeRunFolder(hostDir))
  if (target && !WINDOWS) sshRun(ACTIONS.removeFromHome(ENV_FILE))
  dropBundle?.()
  await forward?.close()
  await standIn?.close()
  if (configAsFound !== undefined) {
    if (configAsFound) fs.writeFileSync(SSH_CONFIG, configAsFound)
    else fs.rmSync(SSH_CONFIG, { force: true })
  }
  note('model-requests', events.filter((e) => e.ev === 'request').map(({ t, path: p, kind, run }) => ({ t, path: p, kind, run })))
  if (OUT) {
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, 'extra-args-readings.json'), JSON.stringify({ leg: LEG.row?.id ?? null, readings, logs, shown }, null, 2))
  }
})

describe('a Claude Code session\'s extra CLI arguments on its machine (aicc_planning #544 part 2)', () => {
  it('1. Add and Check', async () => {
    const configs = [{ id: 'e2e-extra-args', label: 'Extra arguments e2e', sessionType: 'ssh', sshConfig: { host: target.host, port: target.port, username: target.user, ...(WINDOWS ? { remoteOs: 'windows' } : {}) } }]
    const q = await machines.prepare(configs, 'e2e-extra-args')
    if (!q.ok) throw new Error(q.message)
    const r = await machines.add(q.token)
    note('add', r)
    expect(r.ok, JSON.stringify(r)).toBe(true)
    machine = machines.list()[0]
    expect(machine.check.ok, machine.check.detail).toBe(true)
  }, 180_000)

  it(`2. the owner's form, ${OWNER_FORM}: taken, handed to Claude Code as typed, and nothing the app types reaches its warning`, async () => {
    expect(claudeExtraArgsProblem(OWNER_FORM)).toBeNull()
    const s = startTab('channel', OWNER_FORM)
    expect(s.args.slice(-2)).toEqual([DEV_OPTION, CHANNEL])
    try {
      const first = await firstScreen(s, 'channel')
      expect(s.exit, `Claude Code ended at its start: ${first.text}`).toBeUndefined()
      expect(first.text).not.toMatch(REFUSED_RE)
      const lines = wrapperLines()
      note('channel-wrapper-line', lines[lines.length - 1] ?? null)
      expect(lines[lines.length - 1] ?? '', 'the CLI was not handed the two words last').toContain(wrapperShows([DEV_OPTION, CHANNEL]))
      const warning = first.text.includes(WARNING_TITLE)
      note('warning', warning ? 'shown' : 'not-shown')
      if (warning) {
        const rows = await screenOf(s)
        const read = readClaudeScreenWhy(rows.lines)
        note('warning-reading', { screen: read.screen, why: read.why ?? null })
        expect(read.screen).toBe('blocked')
        expect(read.why).toBe('blocking-words')
        expect(rows.lines.map((l) => l.text).join('\n')).toContain(WARNING_CONFIRM)
        // A prompt button's Send, as the door types it: refused, and nothing written.
        const before = events.length
        const sent = await CLAUDE_RUN_SCREEN.prompt!(`e2e-extra-args-channel`, 'p11 probe extra-args-9', PROMPT_OPTS, typingOf(s))
        expect(sent).toEqual({ outcome: 'not-sent', reason: 'prompt-on-screen' })
        expect(s.typed).toEqual([])
        await sleep(2000)
        expect(await screenText(s)).toContain(WARNING_TITLE)
        expect(events.slice(before).some((e) => e.ev === 'request' && e.kind === 'turn')).toBe(false)
        // The user's own answer: Enter on the option the pointer is on, the first.
        s.pty.write('\r')
        await until('Claude Code\'s prompt after the warning was answered', async () => s.exit !== undefined || readClaudeScreenWhy((await screenOf(s)).lines).screen === 'ready', 120_000, 500)
        expect(s.exit, await screenText(s)).toBeUndefined()
      } else {
        expect(first.screen, first.text).toBe('ready')
      }
      // The prompt box up: the door types a prompt, and its turn reaches the model.
      note('channel-screen-at-prompt', await screenText(s))
      const before = events.length
      const sent = await CLAUDE_RUN_SCREEN.prompt!(`e2e-extra-args-channel`, 'p11 probe extra-args-1', PROMPT_OPTS, typingOf(s))
      expect(sent).toEqual({ outcome: 'sent' })
      await until('the prompt\'s turn at the model', () => events.slice(before).some((e) => e.ev === 'request' && e.path === '/v1/messages' && e.kind === 'turn' && e.run === 'extra-args-1'), 120_000, 250)
    } finally {
      note('channel-screen', await screenText(s))
      await endTab(s)
    }
  }, 360_000)

  if (ALL_OPTIONS) {
    /** Each option the table allows, in the form the rule takes on this machine. */
    const forms = (): Array<{ name: string; value: string }> => [
      { name: 'setting-sources', value: '--setting-sources=user,project' },
      { name: 'mcp-config', value: `--mcp-config=${inDir('extra-mcp.json')}` },
      { name: 'strict-mcp-config', value: '--strict-mcp-config' },
      { name: 'plugin-dir', value: `--plugin-dir=${inDir('plugin')}` },
      { name: 'plugin-dir-no-mcp', value: `--plugin-dir-no-mcp=${inDir('plugin')}` },
      { name: 'agent', value: '--agent=aicc-e2e-agent' },
      { name: 'teammate-mode', value: '--teammate-mode=in-process' },
      { name: 'allow-dangerously-skip-permissions', value: '--allow-dangerously-skip-permissions' },
      { name: 'restricted', value: '--restricted' },
    ]

    it('3. the table\'s allowed options are each given a start here', () => {
      const allowed = CLAUDE_ARG_TABLE.filter((r) => r.decision === 'allow').flatMap((r) => r.names)
      expect(forms().map((f) => f.name).sort()).toEqual([...allowed].sort())
      // What they name: an MCP config with no server, a plugin folder of the run's own, an agent in the session's config folder.
      const made = sshRun(`mkdir -p ${quoted(inDir('plugin', '.claude-plugin'))} ${quoted(inDir('config', 'agents'))} && echo MADE`)
      expect(made.out).toContain('MADE')
      put(inDir('extra-mcp.json'), `${JSON.stringify({ mcpServers: {} }, null, 2)}\n`)
      put(inDir('plugin', '.claude-plugin', 'plugin.json'), `${JSON.stringify({ name: 'aicc-e2e-plugin', version: '0.0.1', description: 'A plugin of the extra arguments check (tests/live/remote-extra-args.live.ts).' }, null, 2)}\n`)
      put(inDir('config', 'agents', 'aicc-e2e-agent.md'), '---\nname: aicc-e2e-agent\ndescription: An agent of the extra arguments check (tests/live/remote-extra-args.live.ts).\n---\nAnswer as the session\'s model does.\n')
    }, 120_000)

    for (const { name } of [
      { name: 'setting-sources' }, { name: 'mcp-config' }, { name: 'strict-mcp-config' }, { name: 'plugin-dir' }, { name: 'plugin-dir-no-mcp' },
      { name: 'agent' }, { name: 'teammate-mode' }, { name: 'allow-dangerously-skip-permissions' }, { name: 'restricted' },
    ]) {
      it(`3. --${name}: taken, handed to Claude Code as typed, and Claude Code starts with it`, async () => {
        const value = forms().find((f) => f.name === name)!.value
        expect(claudeExtraArgsProblem(value), value).toBeNull()
        const s = startTab(name, value)
        expect(s.args[s.args.length - 1]).toBe(value)
        try {
          const first = await firstScreen(s, name)
          expect(s.exit, `Claude Code ended at its start with ${value}: ${first.text}`).toBeUndefined()
          expect(first.text).not.toMatch(REFUSED_RE)
          expect(['ready', 'blocked'], first.text).toContain(first.screen)
          const lines = wrapperLines()
          expect(lines[lines.length - 1] ?? '', 'the CLI was not handed the option last').toContain(wrapperShows([value]))
        } finally {
          await endTab(s)
        }
      }, 240_000)
    }
  }

  it('4. Remove', async () => {
    // Each start's tab was ended by its own step.
    inUse = 0
    const m = machine
    expect(m, 'no machine was added').toBeDefined()
    const r = await machines.remove(m!.did)
    note('remove', r)
    expect(r.ok, JSON.stringify(r)).toBe(true)
    machine = undefined
  }, 180_000)
})
