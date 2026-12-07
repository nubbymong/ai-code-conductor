/**
 * Canvas decisions through the session helper on a host (2.1.3-beta.31,
 * aicc_planning#536; plan section 3.4 and section 5's CI line for lane L6):
 * the app's record of each tab's decisions (src/main/canvas/decision-inbox.ts)
 * and its one door, the remote helper's inbox frames, the holder's hook mode
 * handing a decision in its reply to the main agent's Stop, and the typing at
 * the idle prompt read on the holder's screen, under Node, against REAL
 * Claude Code 2.1.332 on a real host over real ssh with key sign-in only,
 * pointed at a model stand-in of this file's own that keeps each request's
 * last user text (the decision's line is looked for there).
 *
 * It needs a helper that offers `inbox` (lane L13, step L13.3): its legs run
 * on the integration branch once that helper is in, as the `remote-helper-e2e`
 * job's step for this file (ci.yml is lane L12's; the step is the paste
 * check's, with REMOTE_INBOX_CLAUDE for REMOTE_PASTE_CLAUDE, its rc step
 * reading ENV_FILE below). Against a helper without `inbox` it fails at step
 * 2, never skips.
 *
 * Where it runs: the dispatch-only `remote-helper-e2e` job of ci.yml, against
 * the runner's localhost sshd, with Claude Code 2.1.332 installed by the job
 * into a prefix of its own. Only there: the model stand-ins listen on this
 * computer's loopback, which a host reaches only when it is this computer.
 * Never the owner's production server: the run refuses the hosts it is given
 * to refuse, and refuses to start without them (./never-hosts.ts).
 * Run as
 *   npx vitest run --config vitest.live.config.ts tests/live/remote-inbox.live.ts --retry=0
 * It fails, never skips, when what it needs is not given.
 *
 * What it takes, from the environment (no secret anywhere):
 *   REMOTE_HELPER_HOSTS, REMOTE_HELPER_BIN, REMOTE_HELPER_MANIFEST
 *                        as the device check takes them
 *   REMOTE_INBOX_CLAUDE  the absolute path of the real Claude Code on the host
 *   REMOTE_HELPER_NEVER  hosts to refuse, beside the hosts file's "never"
 *   REMOTE_HELPER_OUT    a folder for the readings (optional)
 *   REMOTE_HELPER_ROW, REMOTE_HELPER_ARCH, REMOTE_HELPER_RC_FILE
 *                        the leg (tests/live/host-tools.ts)
 *
 * In order:
 *   1. Add the machine (its Check installs the helper).
 *   2. Two Claude Code tabs there, each on a config folder of the run's own
 *      pointed at a model stand-in of its own: each tab's connection acked
 *      `inbox`, its launch asked its holder for it, and the app's record has
 *      its holder attached on the holder's route.
 *   3. A decision filed while a turn runs is put into the holder at once; a
 *      subagent's Stop is handed nothing; at the main agent's Stop it arrives
 *      in the next request, and the record reads it handed.
 *   4. One filed at the idle prompt reaches the model once: exactly one
 *      request's last user text holds its line.
 *   5. One filed after /clear still arrives.
 *   6. With the app not reading for 4 s around a turn's end, and 20 tool
 *      events posted by the tab's own hook command in that time, the
 *      decision filed during the turn still arrives at its end.
 *   7. Two tabs each get only their own decisions.
 * Then: the tabs end, the run's folder on the host and the machine's device
 * folder go.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawnSync } from 'child_process'
import * as fs from 'fs'
import * as http from 'http'
import * as os from 'os'
import * as path from 'path'
import { RemoteMachines, type MachineStore, type RemoteMachineRecord } from '../../src/main/remote-helper/machines'
import { nodeSshRunner, execArgv, sshEnv, type SshTarget } from '../../src/main/remote-helper/ssh-exec'
import { RemoteHelperPty, remoteSessionId } from '../../src/main/remote-helper/session'
import { remoteLaunchOf, type RemoteSignalDeps } from '../../src/main/remote-helper'
import { registerProvider } from '../../src/main/providers'
import type { SessionProvider } from '../../src/main/providers/types'
import { DEFAULT_PROVIDER_ID } from '../../src/shared/providers/ids'
import { claudeRemoteLaunch } from '../../src/main/providers/claude/remote-launch'
import { CLAUDE_RUN_SCREEN } from '../../src/main/providers/claude/run-screen'
import { readBundledHostHelper, type BundledHostHelper } from '../../src/main/remote-helper/manifest'
import { readClaudeScreen } from '../../src/shared/claude-screen'
import type { RunScreenTyping } from '../../src/main/providers/types'
import { decisionInbox, decisionKeyOf, startDecisionInbox } from '../../src/main/canvas/decision-inbox'
import { deliverCanvasMarker, startCanvasMarkerQueue, type CanvasMarkerWiring } from '../../src/main/canvas/canvas-marker-delivery'
import { legOf } from './host-tools'
import { checkTarget } from './never-hosts'

const need = (name: string): string => {
  const v = process.env[name]
  if (!v) throw new Error(`${name} is not set: this check needs it (see the file's header)`)
  return v
}
/** The leg this run is on (tests/live/host-tools.ts). */
const LEG = legOf()

const OUT = process.env.REMOTE_HELPER_OUT
const readings: Record<string, unknown> = {}
const note = (k: string, v: unknown) => { readings[k] = v }
const logs: string[] = []

/** The Claude Code this check runs, and the made-up key its config approves (no secret: the stand-ins take any). */
const CLAUDE_VERSION = '2.1.332'
const FAKE_KEY = 'sk-ant-e2e-fake-key-not-real-0000000000'
/** The env file the job's rc step reads in an interactive login shell (lane L12's step). */
const ENV_FILE = '.aicc-e2e-inbox-env'
/** The canvas every decision of this check is filed on. */
const CANVAS = 'e2e0inbox0canvas'
/** A marker line of the canvas pane's shape, for review `n`. */
const line = (n: number): string => `Review #${n} - 1 note · canvas_review R${n}`
const keyOf = (n: number): string => decisionKeyOf(CANVAS, line(n))

const sleep = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms) })
async function until(what: string, ok: () => boolean | Promise<boolean>, ms: number): Promise<void> {
  const start = Date.now()
  while (!(await ok())) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await sleep(250)
  }
}

// ── the model stand-in: each request's last user text kept, a turn held on demand ──

interface Seen { at: number; turn: boolean; last: string }

/** The text of a message's content: its text parts and its tool results' text. */
function textOf(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map((p) => {
    if (!p || typeof p !== 'object') return ''
    const part = p as { type?: unknown; text?: unknown; content?: unknown }
    if (typeof part.text === 'string') return part.text
    if (part.type === 'tool_result') return textOf(part.content)
    return ''
  }).join('\n')
}

/**
 * A Messages API stand-in on this computer's loopback: answers every turn
 * with the text "ok" (streamed when asked), counts tokens as 1, and keeps
 * each request's last user text. `holdTurn` holds the next turn's answer
 * until its release is called, so a decision can be filed while it runs.
 */
class ModelStandIn {
  readonly seen: Seen[] = []
  private held: { reached: boolean; go: Promise<void>; release: () => void } | null = null
  private readonly srv = http.createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => { chunks.push(c) })
    req.on('end', () => { void this.answer(req, res, Buffer.concat(chunks)) })
  })

  listen(): Promise<number> {
    return new Promise((resolve) => { this.srv.listen(0, '127.0.0.1', () => resolve((this.srv.address() as { port: number }).port)) })
  }

  close(): Promise<void> {
    this.held?.release()
    return new Promise((resolve) => { this.srv.close(() => resolve()) })
  }

  /** Hold the next turn's answer; `reached` reads true once that turn asked. */
  holdTurn(): { reached: () => boolean; release: () => void } {
    let release = () => {}
    const go = new Promise<void>((r) => { release = r })
    const h = { reached: false, go, release: () => release() }
    this.held = h
    return { reached: () => h.reached, release: () => { if (this.held === h) this.held = null; h.release() } }
  }

  /** The turn requests whose last user text holds `text`, from `from`. */
  carrying(text: string, from = 0): Seen[] {
    return this.seen.slice(from).filter((s) => s.turn && s.last.includes(text))
  }

  private async answer(req: http.IncomingMessage, res: http.ServerResponse, raw: Buffer): Promise<void> {
    const at = (req.url ?? '').split('?')[0]
    let body: { messages?: Array<{ role?: unknown; content?: unknown }>; stream?: unknown; tools?: unknown; model?: unknown } = {}
    try { body = JSON.parse(raw.toString('utf8')) as typeof body } catch { body = {} }
    if (req.method === 'POST' && at === '/v1/messages/count_tokens') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ input_tokens: 1 }))
      return
    }
    if (req.method !== 'POST' || at !== '/v1/messages') {
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end('{}')
      return
    }
    const messages = Array.isArray(body.messages) ? body.messages : []
    const lastUser = [...messages].reverse().find((m) => m && m.role === 'user')
    const turn = body.stream === true && Array.isArray(body.tools) && body.tools.length > 0
    this.seen.push({ at: Date.now(), turn, last: lastUser ? textOf(lastUser.content) : '' })
    const held = turn ? this.held : null
    if (held) {
      held.reached = true
      await held.go
    }
    const model = typeof body.model === 'string' ? body.model : 'e2e-inbox'
    const id = `msg_e2e_inbox_${this.seen.length}`
    if (body.stream !== true) {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ id, type: 'message', role: 'assistant', model, content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } }))
      return
    }
    const sse = (event: string, data: unknown) => { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`) }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
    sse('message_start', { type: 'message_start', message: { id, type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } })
    sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
    sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'ok' } })
    sse('content_block_stop', { type: 'content_block_stop', index: 0 })
    sse('message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } })
    sse('message_stop', { type: 'message_stop' })
    res.end()
  }
}

// ── the host, the machine and the tabs ──

let target: SshTarget
let helper: BundledHostHelper
let claude = ''
let machines: RemoteMachines
let machine: RemoteMachineRecord | undefined
/** The run's own folder on the host, inside the home folder. */
let hostDir = ''
const runner = nodeSshRunner(() => 'ssh')

function memoryStore(): MachineStore {
  let v: unknown = null
  return { read: () => v, write: (x) => { v = JSON.parse(JSON.stringify(x)) } }
}

const OWN = 'AICC-E2E-OWN'
/** One plain ssh exec for the test's own steps (not the app's). */
function sshRun(command: string, input?: Buffer): { code: number | null; out: string; err: string } {
  const args = execArgv(target, { version: null }, `echo ${OWN}; ${command}`)
  const r = spawnSync('ssh', args, { input: input ?? Buffer.alloc(0), env: sshEnv(process.env), timeout: 120_000, maxBuffer: 16 * 1024 * 1024 })
  const raw = String(r.stdout ?? '').replace(/\r\n/g, '\n')
  const marker = raw.indexOf(`${OWN}\n`)
  return { code: r.status, out: marker >= 0 ? raw.slice(marker + OWN.length + 1) : '', err: String(r.stderr ?? '') }
}
const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

interface Tab {
  id: string
  standIn: ModelStandIn
  port: number
  pty?: RemoteHelperPty
  exited: boolean
  folder: string
  typed: string[]
}
const tabs: Tab[] = [
  { id: 'inbox-one', standIn: new ModelStandIn(), port: 0, exited: false, folder: '', typed: [] },
  { id: 'inbox-two', standIn: new ModelStandIn(), port: 0, exited: false, folder: '', typed: [] },
]
const tabOf = (id: string): Tab => {
  const t = tabs.find((x) => x.id === id)
  if (!t) throw new Error(`no tab ${id}`)
  return t
}

/** The typing the app's door hands the Claude package for a tab through the
 *  helper: its holder's screen read for the prompt, whole writes. */
function typingOf(t: Tab): RunScreenTyping {
  return {
    leave: '',
    wholeWrites: true,
    live: () => !!t.pty && !t.exited,
    write: (data) => { t.typed.push(data); t.pty!.write(data) },
    settled: (_data, delayMs) => sleep(delayMs),
    heldScreen: () => { const read = t.pty?.screenRead; return read ? read() : Promise.reject(new Error('the tab reads no screen now')) },
  }
}

/** The hook events each tab's holder passed on, by tab. */
const hookEvents: Array<{ id: string; kind: string; agentId?: string }> = []
let hookSink: Parameters<NonNullable<CanvasMarkerWiring['subscribe']>>[0] | null = null
/** The app's side of a tab, with no Electron: the hook events go to the
 *  canvas marker queue, as src/main/index.ts hands them. */
const signals: RemoteSignalDeps = {
  toolsServed: () => false,
  status: () => {},
  event: (id, e) => {
    const agentId = typeof e.payload.agent_id === 'string' && e.payload.agent_id !== '' ? e.payload.agent_id : undefined
    const toolName = typeof e.payload.tool_name === 'string' ? e.payload.tool_name : undefined
    hookEvents.push({ id, kind: e.kind, ...(agentId ? { agentId } : {}) })
    hookSink?.(id, e.kind, { ...(agentId ? { agentId } : {}), ...(toolName ? { toolName } : {}) })
  },
  serve: () => false,
  ended: () => {},
}

/** The tab's holder screen now, as rows of text (for a cause). */
async function screenText(t: Tab): Promise<string> {
  try { return (await t.pty!.screenRead!()).lines.map((l) => l.text).join('\n') } catch (err) { return `(no screen read: ${(err as Error).message})` }
}

async function promptReady(t: Tab, ms = 120_000): Promise<void> {
  await until(`${t.id}'s prompt, ready and empty, on its holder's screen`, async () => {
    const read = t.pty?.screenRead
    if (!read) return false
    try { const r = readClaudeScreen((await read()).lines); return r.screen === 'ready' && r.text === '' } catch { return false }
  }, ms)
}

/** The user types a prompt into the tab, as the terminal would. */
async function prompt(t: Tab, text: string): Promise<void> {
  await promptReady(t)
  t.pty!.write(text)
  await sleep(700)
  t.pty!.write('\r')
}

/** The tab's own hook command for `kind`, from its settings file on the host. */
function hookCommand(t: Tab, kind: string): string {
  const settings = JSON.parse(sshRun(`cat ${q(`${t.folder}/settings.json`)}`).out) as { hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>> }
  const list = settings.hooks[kind]
  if (!list || list.length === 0) throw new Error(`the tab's settings name no ${kind} hook`)
  return list[list.length - 1].hooks[0].command
}

beforeAll(async () => {
  const hosts = JSON.parse(fs.readFileSync(need('REMOTE_HELPER_HOSTS'), 'utf8')) as { host?: unknown; user?: unknown; port?: unknown; never?: unknown }
  target = { host: String(hosts.host), user: String(hosts.user), port: Number(hosts.port ?? 22) }
  const never = checkTarget(target.host, { file: hosts, env: process.env.REMOTE_HELPER_NEVER, githubActions: process.env.GITHUB_ACTIONS, runnerEnvironment: process.env.RUNNER_ENVIRONMENT })
  note('never-hosts', never.why === 'list' ? `${never.list.length} refused` : 'none needed: a GitHub-hosted runner checking its own sshd')
  if (target.host !== '127.0.0.1' && target.host !== 'localhost') throw new Error('this check runs against this computer\'s own sshd only: the model stand-ins listen on its loopback')
  claude = need('REMOTE_INBOX_CLAUDE')
  if (!path.posix.isAbsolute(claude)) throw new Error('REMOTE_INBOX_CLAUDE is the absolute path of Claude Code on the host')
  const bundled = await readBundledHostHelper({ manifest: need('REMOTE_HELPER_MANIFEST'), file: need('REMOTE_HELPER_BIN') }, LEG.row)
  if (!bundled.ok) throw new Error(`the helper and its manifest do not read: ${bundled.why}`)
  helper = bundled.helper
  note('target', `${target.user}@${target.host}:${target.port}`)
  machines = new RemoteMachines({ runner, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [helper] }), inUse: () => tabs.filter((t) => t.pty && !t.exited).length, log: (l) => { logs.push(l) } })
  // The provider, as the registry gives the tab's own: Claude Code's remote
  // launch and run screen (the app registers its packages at boot; under
  // plain Node nothing does). Its run screen says it reads a hook's reply.
  registerProvider({ id: DEFAULT_PROVIDER_ID, displayName: 'Claude Code', remoteLaunch: claudeRemoteLaunch, runScreen: CLAUDE_RUN_SCREEN } as unknown as SessionProvider)
  // The app's record and the marker queue, as src/main/index.ts starts them;
  // a tab with no holder routed for it reads no reply (no gateway here).
  startDecisionInbox({ route: () => ({ route: 'none', why: 'gateway-off' }), takesHookReply: () => true, log: (m) => { logs.push(m) } })
  startCanvasMarkerQueue({
    write: (sessionId, l, canvasId) => CLAUDE_RUN_SCREEN.marker!(sessionId, l, { readyWaitMs: 5_000, ...(canvasId ? { canvasId } : {}) }, typingOf(tabOf(sessionId))),
    onUndelivered: (u) => { logs.push(`[test] not delivered yet: ${JSON.stringify(u)}`) },
    subscribe: (cb) => { hookSink = cb },
  })
  for (const t of tabs) t.port = await t.standIn.listen()
  const up = sshRun('umask 077; d=$(mktemp -d "$HOME/aicc-inbox.XXXXXXXX") && mkdir "$d/one" "$d/two" "$d/project" && cd "$d/project" && echo "$d $(pwd -P)"')
  const [dir, real] = up.out.trim().split('\n').pop()?.split(' ') ?? []
  if (!/^\/[A-Za-z0-9._/-]+\/aicc-inbox\.[A-Za-z0-9]+$/.test(dir ?? '')) throw new Error(`the host folder was not made: ${up.err}`)
  hostDir = dir
  const put = (file: string, text: string) => {
    const r = sshRun(`umask 077; cat > ${q(file)} && echo PUT-OK`, Buffer.from(text))
    if (!r.out.includes('PUT-OK')) throw new Error(`${file} was not written on the host: ${r.err}`)
  }
  // Each tab's config folder: onboarding done, the made-up key approved, the
  // project trusted (every spelling of it), and its own stand-in named in
  // the folder's settings (Claude Code's own `env`).
  const project = { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true, projectOnboardingSeenCount: 1, allowedTools: [] }
  for (const [i, t] of tabs.entries()) {
    const config = {
      hasCompletedOnboarding: true, lastOnboardingVersion: CLAUDE_VERSION, theme: 'dark', numStartups: 1, autoUpdates: false,
      hasAcknowledgedCostThreshold: true, customApiKeyResponses: { approved: [FAKE_KEY.slice(-20)], rejected: [] },
      projects: { [`${hostDir}/project`]: project, [real ?? `${hostDir}/project`]: project },
    }
    const env = { ANTHROPIC_BASE_URL: `http://127.0.0.1:${t.port}`, ANTHROPIC_API_KEY: FAKE_KEY, DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }
    const own = `${hostDir}/${i === 0 ? 'one' : 'two'}`
    put(`${own}/.claude.json`, `${JSON.stringify(config, null, 2)}\n`)
    put(`${own}/settings.json`, `${JSON.stringify({ env }, null, 2)}\n`)
  }
  // The rc step's file: the made-up key only (each tab's stand-in is named
  // in its own config folder).
  const home = sshRun('printf %s "$HOME"').out.trim()
  if (!path.posix.isAbsolute(home)) throw new Error('the host\'s home folder did not read')
  put(`${home}/${ENV_FILE}`, `export ANTHROPIC_API_KEY=${q(FAKE_KEY)}\nexport DISABLE_AUTOUPDATER=1\n`)
  const version = sshRun(`${q(claude)} --version`)
  note('claude-version', version.out.trim())
  if (!version.out.includes(CLAUDE_VERSION)) throw new Error(`REMOTE_INBOX_CLAUDE is not Claude Code ${CLAUDE_VERSION}: ${version.out} ${version.err}`)
}, 180_000)

afterAll(async () => {
  for (const t of tabs) {
    if (t.pty && !t.exited) {
      try { t.pty.kill(); await Promise.race([t.pty.ended, sleep(15_000)]) } catch { /* the readings say what is left */ }
    }
  }
  if (machine) {
    try { await machines.remove(machine.did) } catch { /* the readings say what is left */ }
  }
  if (/^\/[A-Za-z0-9._/-]+\/aicc-inbox\.[A-Za-z0-9]+$/.test(hostDir)) sshRun(`rm -rf -- ${q(hostDir)}`)
  if (target) sshRun(`rm -f -- "$HOME/${ENV_FILE}"`)
  for (const t of tabs) await t.standIn.close()
  note('logs', logs)
  note('hook-events', hookEvents)
  note('record', decisionInbox()?.all() ?? [])
  note('requests', tabs.map((t) => ({ id: t.id, typed: t.typed, seen: t.standIn.seen.map((s) => ({ at: s.at, turn: s.turn, last: s.last.slice(0, 400) })) })))
  if (OUT) {
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, 'remote-inbox.json'), `${JSON.stringify({ at: new Date().toISOString(), host: os.hostname(), readings }, null, 2)}\n`)
  }
})

describe('canvas decisions through the session helper on a host', () => {
  it('1. Add: the machine is checked and its helper installed', async () => {
    const prepared = await machines.prepare([{ id: 'inbox', label: 'inbox host', sessionType: 'ssh', sshConfig: { host: target.host, port: target.port, username: target.user } }], 'inbox')
    expect(prepared.ok, JSON.stringify(prepared)).toBe(true)
    if (!prepared.ok) return
    const added = await machines.add(prepared.token)
    expect(added.ok, added.message).toBe(true)
    ;[machine] = machines.list()
    expect(machine.os).toBe(LEG.os)
  }, 180_000)

  it('2. two Claude Code 2.1.332 tabs there: each connection acked inbox, and the record has its holder on the holder\'s route', async () => {
    expect(machine).toBeDefined()
    const m: RemoteMachineRecord = { ...machine!, claudePath: claude, check: { at: Date.now(), ok: true } }
    for (const [i, t] of tabs.entries()) {
      const plan = remoteLaunchOf(claudeRemoteLaunch, m, { ssh: { host: target.host, port: target.port, username: target.user, remotePath: `${hostDir}/project` } }, null, () => true, remoteSessionId(t.id), 120, 40, false, false, { configDir: `${hostDir}/${i === 0 ? 'one' : 'two'}` })
      t.folder = plan.helper.folder
      t.pty = new RemoteHelperPty({ appPtyId: t.id, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, signals, log: (l) => { logs.push(l) } })
      t.pty.onExit((e) => { t.exited = true; note(`exit-${t.id}`, e) })
    }
    for (const t of tabs) {
      try {
        await until(`${t.id} to read its holder's screen`, () => !!t.pty!.screenRead, 60_000)
        await promptReady(t)
      } catch (err) {
        note(`start-screen-${t.id}`, await screenText(t))
        throw err
      }
      await until(`${t.id}'s holder in the record`, () => decisionInbox()!.hasHolder(t.id), 30_000)
      expect(decisionInbox()!.routeOf(t.id)).toEqual({ route: 'holder' })
    }
  }, 300_000)

  it('3. filed while a turn runs: put into the holder at once, a subagent\'s Stop handed nothing, and at the main agent\'s Stop it arrives in the next request', async () => {
    const t = tabOf('inbox-one')
    const turn = t.standIn.holdTurn()
    const from = t.standIn.seen.length
    await prompt(t, 'inbox check turn three')
    await until('the turn to reach the model', () => turn.reached(), 60_000)
    expect(deliverCanvasMarker(t.id, line(1), CANVAS)).not.toBe('unwired')
    await until('the decision to be put into the holder', () => decisionInbox()!.get(t.id, keyOf(1))?.place === 'holder', 15_000)
    // A subagent's Stop, posted by the tab's own hook command as Claude Code
    // posts it: the hook mode answers it with nothing, and the item stays.
    const sub = sshRun(hookCommand(t, 'Stop'), Buffer.from(JSON.stringify({ hook_event_name: 'Stop', session_id: 'e2e', agent_id: 'e2e-subagent', stop_hook_active: false })))
    expect([sub.code, sub.out.trim()], sub.err).toEqual([0, ''])
    expect(decisionInbox()!.get(t.id, keyOf(1))?.state).not.toBe('handed')
    turn.release()
    await until('the decision in a request after the turn\'s end', () => t.standIn.carrying(line(1), from).length > 0, 90_000)
    await until('the record to read it handed', () => decisionInbox()!.get(t.id, keyOf(1))?.state === 'handed', 30_000)
    await promptReady(t)
    expect(t.standIn.carrying(line(1), from)).toHaveLength(1)
    // Handed by the holder's reply: never typed.
    expect(t.typed.some((d) => d.includes(line(1)))).toBe(false)
  }, 300_000)

  it('4. filed at the idle prompt: it reaches the model once', async () => {
    const t = tabOf('inbox-one')
    await promptReady(t)
    const from = t.standIn.seen.length
    deliverCanvasMarker(t.id, line(2), CANVAS)
    await until('the decision to reach the model', () => t.standIn.carrying(line(2), from).length > 0, 120_000)
    await until('the record to read it delivered', () => ['handed', 'typed'].includes(decisionInbox()!.get(t.id, keyOf(2))?.state ?? ''), 30_000)
    await promptReady(t)
    await sleep(5_000)
    expect(t.standIn.carrying(line(2), from)).toHaveLength(1)
  }, 300_000)

  it('5. filed after /clear: it still arrives', async () => {
    const t = tabOf('inbox-one')
    await prompt(t, '/clear')
    await sleep(3_000)
    await promptReady(t)
    const from = t.standIn.seen.length
    deliverCanvasMarker(t.id, line(3), CANVAS)
    await until('the decision to reach the model after /clear', () => t.standIn.carrying(line(3), from).length > 0, 120_000)
    await promptReady(t)
    expect(t.standIn.carrying(line(3), from)).toHaveLength(1)
  }, 300_000)

  it('6. the app not reading for 4 s around a turn\'s end, 20 tool events posted meanwhile: the decision still arrives at that turn\'s end', async () => {
    const t = tabOf('inbox-one')
    const turn = t.standIn.holdTurn()
    const from = t.standIn.seen.length
    await prompt(t, 'inbox check turn six')
    await until('the turn to reach the model', () => turn.reached(), 60_000)
    deliverCanvasMarker(t.id, line(4), CANVAS)
    await until('the decision to be put into the holder', () => decisionInbox()!.get(t.id, keyOf(4))?.place === 'holder', 15_000)
    const tool = hookCommand(t, 'PostToolUse')
    const payload = JSON.stringify({ hook_event_name: 'PostToolUse', session_id: 'e2e', tool_name: 'Read', tool_input: { file_path: '/dev/null' }, tool_response: { ok: true } })
    // The turn ends now, and this process then reads nothing for the length
    // of one synchronous ssh run: 20 tool events through the tab's own hook
    // command, then 4 s more. The model stand-in, also in this process, takes
    // the next request once it is free again.
    turn.release()
    await sleep(50)
    const started = Date.now()
    const burst = spawnSync('ssh', execArgv(target, { version: null }, `for i in $(seq 20); do printf '%s' ${q(payload)} | ${tool}; done; sleep 4; echo BURST-DONE`), { env: sshEnv(process.env), timeout: 120_000 })
    note('burst', { ms: Date.now() - started, out: String(burst.stdout ?? '').trim().split('\n').pop(), code: burst.status })
    expect(String(burst.stdout ?? '')).toContain('BURST-DONE')
    expect(Date.now() - started).toBeGreaterThanOrEqual(4_000)
    await until('the decision in a request after that turn\'s end', () => t.standIn.carrying(line(4), from).length > 0, 90_000)
    await promptReady(t)
    expect(t.standIn.carrying(line(4), from)).toHaveLength(1)
  }, 300_000)

  it('7. two tabs each get only their own', async () => {
    const one = tabOf('inbox-one')
    const two = tabOf('inbox-two')
    await promptReady(one)
    await promptReady(two)
    const fromOne = one.standIn.seen.length
    const fromTwo = two.standIn.seen.length
    deliverCanvasMarker(one.id, line(5), CANVAS)
    deliverCanvasMarker(two.id, line(6), CANVAS)
    await until('each decision to reach its own tab\'s model', () => one.standIn.carrying(line(5), fromOne).length > 0 && two.standIn.carrying(line(6), fromTwo).length > 0, 120_000)
    await promptReady(one)
    await promptReady(two)
    expect(one.standIn.carrying(line(6), fromOne)).toEqual([])
    expect(two.standIn.carrying(line(5), fromTwo)).toEqual([])
    expect(decisionInbox()!.get(one.id, keyOf(6))).toBeUndefined()
    expect(decisionInbox()!.get(two.id, keyOf(5))).toBeUndefined()
  }, 300_000)
})
