// HOST QUARANTINE: starts the REAL Claude Code CLI on a pseudo-terminal against a loopback model stand-in, and lets it ask for permission. [CI] only -- never run on the owner's machine.
//
// [CI] #861: a question keeps Needs you until it is answered, with the real CLI:
// a permission question of the main agent, Esc at one, one of a background agent
// while the main agent's turn has ended, two of two agents one after the other,
// and an approved command that runs on (of the main agent and of a background
// one): the mark goes with the question, not with the command; and a call a hook
// of the user's own turns down with no question shown, whose mark goes once a
// letter is typed and deleted (the way round the guide gives). The CLI's hooks,
// as the app writes them, go to the app's own gateway, and each event to the
// app's own rule, which reads this terminal's screen as it does a held run's. It runs
// in CI's `claude-conformance` job, on its Windows legs (the job sets
// CCC_CLAUDE_CONFORMANCE_BIN); elsewhere every case is skipped. No sign-in, no
// network beyond loopback, a made-up API key, and fresh folders for every case.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { Terminal } from '@xterm/headless'
import type { HookEvent } from '../../src/shared/hook-types'
import type { SessionProvider } from '../../src/main/providers/types'

vi.mock('../../src/main/config-manager', () => ({ readConfig: () => null }))
vi.mock('../../src/main/pty-manager', () => ({ getActivePtySessionIds: () => [] }))
vi.mock('../../src/main/ipc/channel-handlers', () => ({ pushAttention: () => {} }))

const { HooksGateway } = await import('../../src/main/hooks/hooks-gateway')
const { buildHooksBlock } = await import('../../src/main/hooks/session-hooks-writer')
const { claudeHookKinds } = await import('../../src/main/hooks/helper-hook-commands')
const { routeAttentionEvent } = await import('../../src/main/attention-source')
const { questionScreenKey, questionScreenOutput, forgetQuestionWatch } = await import('../../src/main/question-watch')
const { readXtermScreen } = await import('../../src/shared/codex-screen')
const { ClaudeProvider } = await import('../../src/main/providers/claude')

const BIN = process.env.CCC_CLAUDE_CONFORMANCE_BIN ?? ''
const LIVE = BIN.length > 0 && process.platform === 'win32'
const ROOT = path.resolve(__dirname, '..', '..')
const COLS = 120
const ROWS = 40
const API_KEY = 'sk-ant-qa-attention-placeholder-not-a-key-000000000'
const CASE_MS = 240_000
/** How long a "slow" approved command runs before it writes its file. */
const SLOW_MS = 20_000
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

// -- the model stand-in --------------------------------------------------
type Block = Record<string, unknown>
const blocks = (c: unknown): Block[] => (typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? (c as Block[]) : [])
/** Each scripted call is made once: a later request that quotes a prompt gets text. */
const called = new Set<string>()
let requests = 0
/** The "deny" runs whose refusal has reached the model: that turn is left
 *  unanswered, so it goes on while the case types. */
const refused = new Set<string>()
/** What the user's own PermissionRequest hook answers in such a run. */
const TURN_DOWN = { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'deny', message: 'qa: turned down by a hook' } } }

function reply(res: http.ServerResponse, body: Block, content: Block | Block[], stop: 'end_turn' | 'tool_use'): void {
  const id = ++requests
  const list = Array.isArray(content) ? content : [content]
  const message = { id: `msg_qa_${id}`, type: 'message', role: 'assistant', model: body.model ?? 'qa', stop_sequence: null }
  if (body.stream !== true) {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ...message, content: list, stop_reason: stop, usage: { input_tokens: 10, output_tokens: 1 } }))
    return
  }
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'request-id': `req_qa_${id}` })
  const sse = (event: string, data: unknown): void => { try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`) } catch { /* closed */ } }
  sse('message_start', { type: 'message_start', message: { ...message, content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 1 } } })
  list.forEach((block, index) => {
    if (block.type === 'text') {
      sse('content_block_start', { type: 'content_block_start', index, content_block: { type: 'text', text: '' } })
      sse('content_block_delta', { type: 'content_block_delta', index, delta: { type: 'text_delta', text: block.text } })
    } else {
      sse('content_block_start', { type: 'content_block_start', index, content_block: { type: 'tool_use', id: `toolu_qa_${id}_${index}`, name: block.name, input: {} } })
      sse('content_block_delta', { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } })
    }
    sse('content_block_stop', { type: 'content_block_stop', index })
  })
  sse('message_delta', { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 10 } })
  sse('message_stop', { type: 'message_stop' })
  res.end()
}

const standIn = http.createServer((req, res) => {
  const chunks: Buffer[] = []
  req.on('data', (c: Buffer) => chunks.push(c))
  req.on('end', () => {
    const route = (req.url ?? '').split('?')[0]
    if (route === '/qa-turn-down') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(TURN_DOWN)); return }
    if (route === '/v1/messages/count_tokens') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"input_tokens":1}'); return }
    if (req.method !== 'POST' || route !== '/v1/messages') { res.writeHead(404); res.end('{}'); return }
    let body: Block = {}
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Block } catch { body = {} }
    const say = (text: string): void => reply(res, body, { type: 'text', text }, 'end_turn')
    const tools = Array.isArray(body.tools) ? (body.tools as Array<{ name?: string }>).map((t) => String(t?.name ?? '')) : []
    if (body.stream !== true || tools.length === 0) return say('ok')
    const msgs = Array.isArray(body.messages) ? (body.messages as Array<{ role?: string; content?: unknown }>) : []
    const last = blocks([...msgs].reverse().find((m) => m?.role === 'user')?.content)
    if (last.some((b) => b?.type === 'tool_result')) {
      const asked = msgs.filter((x) => x?.role === 'user').flatMap((x) => blocks(x.content)).map((b) => (typeof b?.text === 'string' ? b.text : '')).join('\n')
      const denied = /\bqa deny ([a-z0-9-]+)/.exec(asked)
      if (denied) { refused.add(denied[1]); return }
      return say('qa done')
    }
    const m = /\bqa (main|deny|subask|sub|two) ([a-z0-9-]+)/.exec(last.map((b) => (typeof b?.text === 'string' ? b.text : '')).join('\n'))
    if (!m || called.has(`${m[1]} ${m[2]}`)) return say('qa ok')
    called.add(`${m[1]} ${m[2]}`)
    if (m[1] === 'sub' || m[1] === 'two') {
      const name = ['Agent', 'Task'].find((t) => tools.includes(t))
      if (!name) return say('qa no agent tool')
      const agent = (tag: string): Block => ({ type: 'tool_use', name, input: { description: 'qa helper', prompt: `qa subask ${tag}`, subagent_type: 'general-purpose', run_in_background: true } })
      return reply(res, body, m[1] === 'sub' ? agent(m[2]) : [agent(`slow-${m[2]}a`), agent(`slow-${m[2]}b`)], 'tool_use')
    }
    // A command Claude Code asks permission for: it writes a file, a "slow" one
    // only after 20 s.
    const write = `require('fs').writeFileSync('qa-${m[2]}.txt','x')`
    const js = m[2].startsWith('slow') ? `setTimeout(()=>${write},${SLOW_MS})` : write
    reply(res, body, { type: 'tool_use', name: 'Bash', input: { command: `node -e "${js}"`, description: 'qa writes a file' } }, 'tool_use')
  })
})

// -- node-pty, the way the app's own spawns take it ------------------------
interface PtyHandle {
  write(data: string): void
  kill(): void
  onData(cb: (d: string) => void): void
  onExit(cb: (e: { exitCode: number }) => void): void
}
function spawnPty(file: string, args: string[], cwd: string, env: Record<string, string>): PtyHandle {
  const nodePty = createRequire(path.join(ROOT, 'package.json'))('node-pty') as { spawn: (f: string, a: string[], o: Record<string, unknown>) => PtyHandle }
  return nodePty.spawn(file, args, { name: 'xterm-256color', cols: COLS, rows: ROWS, cwd, env, useConpty: true })
}

// -- one run ---------------------------------------------------------------
const READY = /(?:^|\n) {0,2}\u2500{8,} *\n {0,2}[\u276f>](?:[ \u00a0][^\n]*)?\n {0,2}\u2500{8,}/u
const BUSY = /esc to interrupt/i
const QUESTION = /Do you want to (?:proceed|allow)/i
const START_RULES = [
  { re: /text style|Dark mode/i, keys: ['\r'] },
  { re: /use this API key/i, keys: ['\u001b[A', '\r'] },
  { re: /trust (the files in )?this folder/i, keys: ['\r'] },
  { re: /Press Enter to continue/i, keys: ['\r'] },
]
const claude: SessionProvider = new ClaudeProvider()
let version = ''
let gateway: InstanceType<typeof HooksGateway>
let gatewayPort = 0
let standInPort = 0
let runs = 0

interface Run {
  events: HookEvent[]
  /** The mark as the app last pushed it (false before any push). */
  marked(): boolean
  /** Every mark pushed, in order. */
  pushes: boolean[]
  /** Whether a scripted command has written its file. */
  wrote(tag: string): boolean
  screen(): string
  type(data: string): Promise<void>
  submit(line: string): Promise<void>
  until(pred: () => boolean, label: string, ms?: number): Promise<void>
  end(): Promise<void>
}

/** `turnDown`: beside the app's hooks, one of the user's own that denies every
 *  permission request, so no question is shown. */
async function start(name: string, o: { turnDown?: boolean } = {}): Promise<Run> {
  const sid = `qa-attention-${++runs}`
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-qa-attention-'))
  const d: Record<string, string> = {}
  for (const n of ['home', 'appdata', 'localappdata', 'claude', 'tmp', 'work']) { d[n] = path.join(base, n); fs.mkdirSync(d[n], { recursive: true }) }
  const project = { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true, projectOnboardingSeenCount: 1, allowedTools: [] }
  fs.writeFileSync(path.join(d.claude, '.claude.json'), JSON.stringify({
    hasCompletedOnboarding: true, lastOnboardingVersion: version, theme: 'dark', numStartups: 3, autoUpdates: false,
    hasAcknowledgedCostThreshold: true, customApiKeyResponses: { approved: [API_KEY.slice(-20)], rejected: [] },
    projects: { [d.work]: project, [d.work.replace(/\\/g, '/')]: project },
  }))
  const events: HookEvent[] = []
  const pushes: boolean[] = []
  const pane = new Terminal({ cols: COLS, rows: ROWS, scrollback: 500, allowProposedApi: true })
  // The rule reads this pane through the package's own member, as it reads the screen of a run a helper holds.
  const held = async () => ({ cols: COLS, rows: ROWS, cut: false, title: null, lines: readXtermScreen(pane) })
  const unsubscribe = gateway.subscribe((e) => {
    if (e.sessionId !== sid) return
    events.push(e)
    routeAttentionEvent(e, { assistantOf: () => claude, push: (_sid, needs) => { pushes.push(needs) }, readScreen: (id) => claude.runScreen!.readQuestion!(id, held) })
  })
  const settingsFile = path.join(d.claude, 'qa-settings.json')
  const hooks = buildHooksBlock(sid, gatewayPort, gateway.registerSession(sid), version)
  if (o.turnDown) hooks.PermissionRequest.push({ matcher: '', hooks: [{ type: 'http', url: `http://127.0.0.1:${standInPort}/qa-turn-down` }] })
  fs.writeFileSync(settingsFile, JSON.stringify({ hooks }))
  const env: Record<string, string> = {}
  for (const n of ['PATH', 'PATHEXT', 'SystemRoot', 'windir', 'ComSpec', 'SystemDrive', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'CommonProgramFiles', 'CommonProgramFiles(x86)', 'CommonProgramW6432', 'ProgramData', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS', 'USERNAME', 'USERDOMAIN', 'COMPUTERNAME']) {
    if (process.env[n]) env[n] = process.env[n] as string
  }
  Object.assign(env, {
    HOME: d.home, USERPROFILE: d.home, APPDATA: d.appdata, LOCALAPPDATA: d.localappdata, CLAUDE_CONFIG_DIR: d.claude, TEMP: d.tmp, TMP: d.tmp,
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${standInPort}`, ANTHROPIC_API_KEY: API_KEY, DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1',
    DISABLE_ERROR_REPORTING: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  })
  // The mode that asks. Claude Code 2.1.283 and later starts in auto mode when
  // nothing says otherwise, which asks no permission question of its own (and,
  // behind a gateway like this one, shows its own notice that it cannot check).
  const term = spawnPty(BIN, ['--permission-mode', 'default', '--settings', settingsFile], d.work, env)
  let exited = false
  pane.onData((x) => { try { term.write(x) } catch { /* ended */ } })
  term.onData((x) => pane.write(x, () => questionScreenOutput(sid)))
  term.onExit(() => { exited = true })

  const screen = (): string => {
    const buf = pane.buffer.active
    const rows: string[] = []
    for (let y = buf.baseY; y < buf.baseY + pane.rows; y++) rows.push(buf.getLine(y)?.translateToString(true).replace(/\s+$/, '') ?? '')
    return rows.join('\n')
  }
  const type = async (s: string): Promise<void> => { questionScreenKey(sid, s); try { term.write(s) } catch { /* ended */ } await sleep(200) }
  const seen = (): string => JSON.stringify({ events: events.map((e) => [e.event, e.agentId ? 'agent' : 'main']), pushes, rows: screen().split('\n').filter((r) => r.trim() !== '').slice(-18) })
  const until = async (pred: () => boolean, label: string, ms = 60_000): Promise<void> => {
    const end = Date.now() + ms
    for (;;) {
      await sleep(150)
      await new Promise<void>((r) => pane.write('', () => r()))
      if (pred()) return
      if (exited || Date.now() >= end) throw new Error(`${name}: ${label} ${exited ? 'never came: Claude Code ended' : `not within ${ms} ms`} ${seen()}`)
    }
  }
  const run: Run = {
    events,
    marked: () => pushes.at(-1) === true,
    pushes,
    wrote: (tag) => fs.existsSync(path.join(d.work, `qa-${tag}.txt`)),
    screen,
    type,
    submit: async (line) => { await type(line); await sleep(300); await type('\r') },
    until,
    end: async () => {
      console.log(`QUESTION-ATTENTION ${name}: Claude Code ${version} ${seen()}`)
      unsubscribe()
      forgetQuestionWatch(sid)
      gateway.unregisterSession(sid)
      if (!exited) { try { term.kill() } catch { /* gone */ } }
      await sleep(500)
      try { pane.dispose() } catch { /* gone */ }
      try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 }) } catch { /* a leftover temp folder is harmless */ }
    },
  }
  // To the first ready prompt, answering what a first start asks.
  const used = new Map<number, number>()
  const readyBy = Date.now() + 60_000
  while (!(READY.test(screen()) && !BUSY.test(screen()))) {
    await sleep(300)
    const i = START_RULES.findIndex((r) => r.re.test(screen()))
    if (i >= 0 && (used.get(i) ?? 0) < 3) { used.set(i, (used.get(i) ?? 0) + 1); for (const key of START_RULES[i].keys) await type(key); await sleep(800) }
    if (exited || Date.now() >= readyBy) { await run.end(); throw new Error(`${name}: no ready prompt ${seen()}`) }
  }
  await sleep(800)
  return run
}

describe.skipIf(!LIVE)('Needs you from the real Claude Code\'s own hooks (Windows)', () => {
  beforeAll(async () => {
    version = (execFileSync(BIN, ['--version'], { encoding: 'utf8', timeout: 30_000, windowsHide: true }).match(/\d+\.\d+\.\d+/) ?? [''])[0]
    await new Promise<void>((r) => standIn.listen(0, '127.0.0.1', r))
    standInPort = (standIn.address() as { port: number }).port
    gateway = new HooksGateway({ emit: () => {}, defaultPort: 0 })
    gatewayPort = (await gateway.start()).port!
  }, 60_000)

  afterAll(async () => {
    await gateway?.stop()
    standIn.closeAllConnections()
    await new Promise<void>((r) => standIn.close(() => r()))
  }, 30_000)

  it('a permission question of the main agent: Needs you while it shows, gone once it is answered', async () => {
    const run = await start('main')
    try {
      await run.submit('qa main m1')
      await run.until(() => QUESTION.test(run.screen()), 'the question')
      await run.until(() => run.marked(), 'Needs you', 5_000)
      await sleep(3_000)
      expect(run.marked(), 'still asking: still marked').toBe(true)
      await run.type('\r')
      await run.until(() => !run.marked(), 'the mark gone once answered', 30_000)
    } finally { await run.end() }
  }, CASE_MS)

  it('Esc at the question ends it', async () => {
    const run = await start('esc')
    try {
      await run.submit('qa main m2')
      await run.until(() => QUESTION.test(run.screen()), 'the question')
      await run.until(() => run.marked(), 'Needs you', 5_000)
      await sleep(1_500)
      await run.type('\x1b')
      await run.until(() => !QUESTION.test(run.screen()), 'the question dismissed', 15_000)
      // With no prompt sent, on every version: one that says Esc was pressed
      // (the app asks it to), and an older one by its screen.
      await run.until(() => !run.marked(), 'the mark gone after Esc', 15_000)
      if (claudeHookKinds(['Interrupt'], version).length === 1) {
        expect(run.events.some((e) => e.event === 'Interrupt'), 'Interrupt was sent').toBe(true)
      }
    } finally { await run.end() }
  }, CASE_MS)

  it('a background agent asks while the main agent\'s turn is over: Needs you stays until it is answered', async () => {
    const run = await start('background')
    try {
      await run.submit('qa sub s1')
      await run.until(() => QUESTION.test(run.screen()), 'the background agent\'s question', 90_000)
      await run.until(() => run.marked(), 'Needs you', 5_000)
      await run.until(() => run.events.some((e) => e.event === 'Stop' && !e.agentId), 'the main agent\'s turn ended', 30_000)
      await sleep(3_000)
      expect(run.marked(), 'the main turn is over and the agent still asks').toBe(true)
      const asked = run.events.filter((e) => e.event === 'PermissionRequest')
      console.log(`QUESTION-ATTENTION background: PermissionRequest ${JSON.stringify(asked.map((e) => ({ namesAnAgent: !!e.agentId, tool: e.toolName })))}`)
      await run.type('\r')
      await run.until(() => !run.marked(), 'the mark gone once answered', 30_000)
    } finally { await run.end() }
  }, CASE_MS)

  // No version says a permission was given: an approved command that runs on
  // waits for nobody, and only the screen tells.
  it.each([['the main agent', 'main', 'slow-m3'], ['a background agent', 'sub', 'slow-s3']])('an approved command of %s runs on: the mark goes while it still runs', async (_who, kind, tag) => {
    const run = await start(`running-${kind}`)
    try {
      await run.submit(`qa ${kind} ${tag}`)
      await run.until(() => QUESTION.test(run.screen()), 'the question', 90_000)
      await run.until(() => run.marked(), 'Needs you', 5_000)
      await sleep(1_500)
      await run.type('\r')
      await run.until(() => !run.marked(), 'the mark gone once answered', 12_000)
      expect(run.wrote(tag), 'the approved command is still running').toBe(false)
      expect(run.events.some((e) => e.event === 'PostToolUse' && e.toolName === 'Bash'), 'no event has said it ended').toBe(false)
      await run.until(() => run.wrote(tag), 'the command finished', 60_000)
      expect(run.marked()).toBe(false)
    } finally { await run.end() }
  }, CASE_MS)

  // The way round the guide gives: no event and no screen says this call is over.
  it('a call a hook of your own turns down, with no question shown: the mark goes once a letter is typed and deleted', async () => {
    const run = await start('turned-down', { turnDown: true })
    try {
      await run.submit('qa deny d1')
      await run.until(() => refused.has('d1'), 'the refusal reached the model', 90_000)
      await run.until(() => run.events.some((e) => e.event === 'PermissionRequest'), 'the permission request', 10_000)
      // Past the reads a new question gets: none has seen one.
      await sleep(8_000)
      expect(QUESTION.test(run.screen()), 'no question is on the screen').toBe(false)
      expect(run.marked(), 'turned down with no question shown, and still marked').toBe(true)
      await run.type('a')
      await run.type('\x7f')
      await run.until(() => !run.marked(), 'the mark gone after a letter typed and deleted', 10_000)
      expect(run.wrote('d1'), 'the call never ran').toBe(false)
    } finally { await run.end() }
  }, CASE_MS)

  it('two background agents ask, one after the other: the mark stands in between and at the second', async () => {
    const run = await start('two')
    try {
      await run.submit('qa two t1')
      await run.until(() => QUESTION.test(run.screen()), 'the first question', 90_000)
      await run.until(() => run.marked(), 'Needs you', 5_000)
      await sleep(3_000)
      console.log(`QUESTION-ATTENTION two: PermissionRequest before the first answer: ${run.events.filter((e) => e.event === 'PermissionRequest').length}`)
      const from = run.pushes.length
      await run.type('\r')
      await sleep(3_000)
      expect(QUESTION.test(run.screen()), 'the second question is up').toBe(true)
      expect(run.pushes.slice(from), 'the mark was never taken down').not.toContain(false)
      expect(run.marked()).toBe(true)
      await run.type('\r')
      await run.until(() => !run.marked(), 'the mark gone once both are answered', 15_000)
      expect(run.wrote('slow-t1b') || run.wrote('slow-t1a'), 'the approved commands are still running').toBe(false)
    } finally { await run.end() }
  }, CASE_MS)
})
