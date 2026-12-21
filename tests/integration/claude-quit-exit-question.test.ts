// HOST QUARANTINE: starts the REAL Claude Code CLI on a pseudo-terminal, against a loopback model stand-in, with a background shell running. [CI] only -- never run on the owner's machine.
//
// [CI] The quit types no answer to Claude Code's own question about background work,
// against the real CLI (QWARN40, the owner's decision of 18 Dec 2026, which reverses
// issue 803). It runs only in CI's `quit-exit-real-cli` job (a dispatch with
// `quit_exit_real_cli`), which installs Claude Code 2.1.351 into a prefix of its
// own and sets CCC_QUIT_EXIT_CLAUDE_BIN; without it every case is skipped. Windows
// only: the tabs the quit was timed on are Windows tabs. Never on the owner's
// workstation. Each run gets a fresh Claude folder, a home and temp folders of its
// own and an environment that names no account, no key and no folder of the
// caller's; the CLI is pointed at a model stand-in on a loopback port (no sign-in,
// no network, no secret; the API key it is given is made up).
//
// What it holds. With a background shell running, `/exit` does not end Claude Code:
// it asks "Background work is running" (1. Exit and stop tasks, 2. Move to
// background and exit, 3. Stay) and waits (CI run 50233665447: nothing ended within
// 8 s). The app does not answer it: users end their own sessions, and the close
// dialog warns them first (components/KeepRunningDialog.tsx). A quit still asks every
// session to exit and stops what still runs at the 5 s cap. The cases run the app's
// own quit keys: the real session-input module (sendExitKeys) over the keys the real
// Claude Code package names, a run whose screen read is the headless pane the CLI's
// output feeds (what a held tab gets from its holder), counting how often it is read:
//   idle  no background work: Claude Code ends by itself, inside 2 s, with code 0;
//   bg    a background shell running, with the app's own status line stanza and its
//         per-session hook set in the settings, as a local tab has them: the three
//         keys are written (Escape, Ctrl-C, /exit and Enter, nothing after them), the
//         screen is never read, the question is up at 700 ms, at 4,900 ms and still up
//         at 4,990 ms, and the cap's kill (this file does what gracefulExitPty does at
//         5 s) ends the tab, with the transcript whole and no `/exit` sent to the model.
// The shell the kill leaves behind is PRINTED, not asserted: this job kills through
// node-pty, not through the session helper's holder, which ends its process tree.
// The product has no reader of the question any more; a local check of the question's
// title row and its marked first choice stands in, so the file imports none.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { execFile, execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { Terminal } from '@xterm/headless'
import type { IPty } from 'node-pty'

const h = vi.hoisted(() => ({ logs: [] as string[], keys: [] as unknown[] }))
vi.mock('../../src/main/remote-helper', () => ({ isRemoteHelperTab: () => false, remoteTabScreen: () => undefined }))
vi.mock('../../src/main/providers', () => ({ getProvider: () => ({ exitKeys: h.keys }) }))
vi.mock('../../src/main/debug-logger', () => ({
  logInfo: (m: string) => { h.logs.push(m) }, logWarn: (m: string) => { h.logs.push(m) }, logError: () => {}, logDebug: () => {},
}))

const { sendExitKeys, setSessionInputPorts } = await import('../../src/main/session-input')
const { createClaudePackage } = await import('../../src/main/providers/claude')
// The app's own per-session settings pieces, for the background shell case: the hooks it injects (the gateway form) and its status line.
const { buildHooksBlock } = await import('../../src/main/hooks/session-hooks-writer')
const { buildStatuslineSetting } = await import('../../src/main/providers/claude/statusline-command')
const { deployClaudeStatuslineScript } = await import('../../src/main/providers/claude/statusline')

const BIN = process.env.CCC_QUIT_EXIT_CLAUDE_BIN ?? ''
const LIVE = BIN.length > 0 && process.platform === 'win32'
const OUT_FILE = process.env.CCC_QUIT_EXIT_OUT ?? ''
const ROOT = path.resolve(__dirname, '..', '..')

const COLS = 120
const ROWS = 40
/** The quit's own cap (gracefulExitPty's 5 s): a tab still up then is killed, as the app does. */
const CAP_MS = 5000
/** What the app types at a quit into a Claude Code it started: Escape, Ctrl-C, then /exit and Enter. Nothing else. */
const THREE_KEYS = ['\x1b', '\x03', '/exit\r']
const API_KEY = 'sk-ant-qx-quit-placeholder-not-a-key-000000000000'
const SLEEP_SECONDS = 297
const SID = 'quit-real-claude'
/** The per-session hook token the hook block carries; the stand-in checks none. */
const HOOK_SECRET = 'qx-hook-token-not-a-secret'
const CASE_MS = 240_000

const now = (): number => Date.now()
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

// -- the model stand-in --------------------------------------------------
interface StandInEvent { kind: string; run: string | null; turn: boolean; exitText: boolean; at: number }
const events: StandInEvent[] = []
const blocks = (c: unknown): Array<Record<string, unknown>> => (typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? (c as Array<Record<string, unknown>>) : [])

function sse(res: http.ServerResponse, event: string, data: unknown): void {
  try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`) } catch { /* closed */ }
}
function begin(res: http.ServerResponse, body: Record<string, unknown>, id: number): void {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'request-id': `req_qx_${id}` })
  sse(res, 'message_start', { type: 'message_start', message: { id: `msg_qx_${id}`, type: 'message', role: 'assistant', model: body.model ?? 'qx', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } })
}
function sayText(res: http.ServerResponse, body: Record<string, unknown>, id: number, text: string): void {
  if (body.stream !== true) {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ id: `msg_qx_${id}`, type: 'message', role: 'assistant', model: body.model ?? 'qx', content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } }))
    return
  }
  begin(res, body, id)
  sse(res, 'content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
  sse(res, 'content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } })
  sse(res, 'content_block_stop', { type: 'content_block_stop', index: 0 })
  sse(res, 'message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } })
  sse(res, 'message_stop', { type: 'message_stop' })
  res.end()
}
function callTool(res: http.ServerResponse, body: Record<string, unknown>, id: number, name: string, input: unknown): void {
  begin(res, body, id)
  sse(res, 'content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: `toolu_qx_${id}`, name, input: {} } })
  sse(res, 'content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } })
  sse(res, 'content_block_stop', { type: 'content_block_stop', index: 0 })
  sse(res, 'message_delta', { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 10 } })
  sse(res, 'message_stop', { type: 'message_stop' })
  res.end()
}
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = []
  req.on('data', (c: Buffer) => chunks.push(c))
  req.on('end', () => {
    const id = events.length + 1
    const route = (req.url ?? '').split('?')[0]
    let body: Record<string, unknown> = {}
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown> } catch { body = {} }
    // The app's hooks gateway answers an event with an empty object and nothing else; so does this.
    if (route.startsWith('/hook/')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); return }
    if (route === '/v1/messages/count_tokens') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"input_tokens":1}'); return }
    if (req.method !== 'POST' || route !== '/v1/messages') { res.writeHead(404); res.end('{}'); return }
    const tools = Array.isArray(body.tools) ? (body.tools as Array<{ name?: string }>).map((t) => t?.name).filter(Boolean) : []
    const turn = body.stream === true && tools.length > 0
    const msgs = Array.isArray(body.messages) ? (body.messages as Array<{ role?: string; content?: unknown }>) : []
    const last = [...msgs].reverse().find((m) => m?.role === 'user')
    const lastBlocks = last ? blocks(last.content) : []
    const result = lastBlocks.find((b) => b?.type === 'tool_result' && String(b.tool_use_id ?? '').startsWith('toolu_qx_'))
    const text = lastBlocks.map((b) => (typeof b?.text === 'string' ? b.text : '')).join('\n')
    const m = /qx (hello|bg) ([a-z0-9-]+)/.exec(text)
    events.push({ kind: result ? 'result' : m ? m[1] : 'other', run: m ? m[2] : null, turn, exitText: /\/exit/.test(text), at: now() })
    if (!turn) return sayText(res, body, id, 'ok')
    if (result) return sayText(res, body, id, 'qx done')
    if (!m) return sayText(res, body, id, 'ok')
    if (m[1] === 'bg') {
      return tools.includes('Bash')
        ? callTool(res, body, id, 'Bash', { command: `sleep ${SLEEP_SECONDS}`, description: 'qx background', run_in_background: true })
        : sayText(res, body, id, 'qx no bash')
    }
    return sayText(res, body, id, 'qx ok hello')
  })
})

// -- the screen ------------------------------------------------------------
function rowsOf(pane: Terminal): string[] {
  const buf = pane.buffer.active
  const rows: string[] = []
  for (let y = buf.baseY; y < buf.baseY + pane.rows; y++) {
    const l = buf.getLine(y)
    rows.push(l ? l.translateToString(true).replace(/\s+$/, '') : '')
  }
  return rows
}
const settled = (pane: Terminal): Promise<void> => new Promise((r) => pane.write('', () => r()))
/** What a held tab's holder answers a screen read with (HeldScreenRows): the rows of the pane the CLI's output feeds. */
async function heldRows(pane: Terminal): Promise<{ cols: number; rows: number; cut: boolean; title: string; lines: Array<{ text: string; typed: string }> }> {
  await settled(pane)
  return { cols: COLS, rows: ROWS, cut: false, title: '', lines: rowsOf(pane).map((t) => ({ text: t, typed: t })) }
}
const READY = /(?:^|\n) {0,2}\u2500{8,} *\n {0,2}[\u276f>](?:[ \u00a0][^\n]*)?\n {0,2}\u2500{8,}/u
const BUSY = /esc to interrupt/i
const START_RULES = [
  { label: 'theme', re: /text style|Dark mode/i, keys: ['\r'] },
  { label: 'api key', re: /use this API key/i, keys: ['\u001b[A', '\r'] },
  { label: 'trust', re: /trust (the files in )?this folder/i, keys: ['\r'] },
  { label: 'enter', re: /Press Enter to continue/i, keys: ['\r'] },
]

/** Whether the pane shows Claude Code's question about background work with its first choice marked: a check made
 *  here, in the test, on the rows of the pane. The app reads nothing of the kind and types no answer to it. */
const QUESTION_TITLE = /Background work is running/i
const QUESTION_ANSWER = /[\u276f>] *1\. *Exit and stop tasks/u
function questionShown(rows: string[]): boolean {
  return rows.some((l) => QUESTION_TITLE.test(l)) && rows.some((l) => QUESTION_ANSWER.test(l))
}

// -- processes -------------------------------------------------------------
interface ListedProcess { pid: number; name: string; cmd: string }
function listProcesses(): Promise<ListedProcess[]> {
  return new Promise((resolve) => {
    const ps = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const cmd = 'Get-CimInstance Win32_Process | ForEach-Object { [pscustomobject]@{ p = [int]$_.ProcessId; n = [string]$_.Name; c = [string]$_.CommandLine } } | ConvertTo-Json -Compress'
    execFile(ps, ['-NoProfile', '-NonInteractive', '-Command', cmd], { windowsHide: true, timeout: 60_000, maxBuffer: 1 << 24 }, (err, out) => {
      if (err) { resolve([]); return }
      try { resolve(([] as Array<{ p: number; n: string; c: string | null }>).concat(JSON.parse(out)).map((x) => ({ pid: x.p, name: x.n, cmd: x.c ?? '' }))) } catch { resolve([]) }
    })
  })
}

// -- node-pty, the way the app's own spawns take it ------------------------
interface PtyHandle {
  write(data: string): void
  kill(): void
  onData(cb: (d: string) => void): void
  onExit(cb: (e: { exitCode: number }) => void): void
}
function spawnPty(file: string, args: string[], cwd: string, env: Record<string, string>): PtyHandle {
  const nodePty = createRequire(path.join(ROOT, 'package.json'))('node-pty') as { spawn: (f: string, a: string[], o: Record<string, unknown>) => PtyHandle }
  let mode: Record<string, unknown> = { useConpty: true }
  const dir = path.join(ROOT, 'node_modules', 'node-pty')
  for (const d of ['build/Release', `prebuilds/${process.platform}-${process.arch}`]) {
    const p = path.join(dir, d)
    if (fs.existsSync(path.join(p, 'conpty.node')) && ['conpty.dll', 'OpenConsole.exe'].every((f) => fs.existsSync(path.join(p, 'conpty', f)))) { mode = { useConpty: true, useConptyDll: true }; break }
  }
  return nodePty.spawn(file, args, { name: 'xterm-256color', cols: COLS, rows: ROWS, cwd, env, ...mode })
}

// -- one run ---------------------------------------------------------------
type Case = 'idle' | 'bg'
interface QuitRun {
  /** ms from the quit's start to node-pty's exit, or null when the cap was reached. */
  goneMs: number | null
  exitCode: number | null
  /** What the quit wrote into the tab, in order. */
  writes: string[]
  /** The question is on the screen 700 ms into the quit, 4,900 ms into it, and the tab is still up at 4,990 ms. */
  questionAt700: boolean
  questionAt4900: boolean
  upAt4990: boolean
  endedBefore700: boolean
  /** ms from the cap's kill (at 5 s, done here as gracefulExitPty does) to node-pty's exit, or null when it did not end. */
  killedGoneMs: number | null
  /** A turn whose prompt held /exit reached the stand-in. */
  strayExit: boolean
  transcriptWhole: boolean | null
  leftovers: string[]
  /** How many times the quit read the run's screen: none. */
  screenReads: number
  /** Log lines the quit wrote for the session: none. */
  logged: number
  /** The run's settings held the app's status line stanza and its per-session hook set (the background shell case). */
  appSettings: boolean
  couldNot?: string
}
const spawnedTerms: PtyHandle[] = []
let port = 0
let version = ''

async function quitFrom(state: Case): Promise<QuitRun> {
  const runId = `${state}-${now().toString(36)}`
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-quit-exit-'))
  const d: Record<string, string> = { base }
  for (const n of ['home', 'appdata', 'localappdata', 'claude', 'tmp', 'work']) { d[n] = path.join(base, n); fs.mkdirSync(d[n], { recursive: true }) }
  const proj = { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true, projectOnboardingSeenCount: 1, allowedTools: [] }
  fs.writeFileSync(path.join(d.claude, '.claude.json'), JSON.stringify({
    hasCompletedOnboarding: true, lastOnboardingVersion: version, theme: 'dark', numStartups: 3, autoUpdates: false,
    hasAcknowledgedCostThreshold: true, customApiKeyResponses: { approved: [API_KEY.slice(-20)], rejected: [] },
    projects: { [d.work]: proj, [d.work.replace(/\\/g, '/')]: proj },
  }, null, 2))
  const settings: Record<string, unknown> = {}
  if (state === 'bg') settings.permissions = { allow: ['Bash'] }
  let appSettings = false
  // Every local tab of the app has its status line and its per-session hooks (the Claude package's status line, the
  // hook block the app injects), so the background shell case has them too: a status row under the question's hint,
  // or a hook's output on the screen, would show here. The status line is the app's own deployed script; the hooks go
  // to the stand-in, which answers them as the app's gateway does. (The helper's own command hooks need the helper,
  // which this job does not build.)
  if (state === 'bg') {
    const resources = path.join(d.base, 'resources')
    await deployClaudeStatuslineScript(resources)
    settings.statusLine = buildStatuslineSetting(resources, SID)
    settings.hooks = buildHooksBlock(SID, port, HOOK_SECRET)
    // null when the folder's path is one a shell reads as more than a path: the case then fails on this reading.
    if (settings.statusLine !== null) appSettings = true
  }
  const settingsFile = path.join(d.claude, 'qx-settings.json')
  fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2))
  const env: Record<string, string> = {}
  for (const n of ['PATH', 'PATHEXT', 'SystemRoot', 'windir', 'ComSpec', 'SystemDrive', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'CommonProgramFiles', 'CommonProgramFiles(x86)', 'CommonProgramW6432', 'ProgramData', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS', 'USERNAME', 'USERDOMAIN', 'COMPUTERNAME']) {
    if (process.env[n]) env[n] = process.env[n] as string
  }
  Object.assign(env, {
    HOME: d.home, USERPROFILE: d.home, APPDATA: d.appdata, LOCALAPPDATA: d.localappdata, CLAUDE_CONFIG_DIR: d.claude, TEMP: d.tmp, TMP: d.tmp,
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ANTHROPIC_API_KEY: API_KEY, DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1',
    DISABLE_ERROR_REPORTING: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  })

  const out: QuitRun = { goneMs: null, exitCode: null, writes: [], questionAt700: false, questionAt4900: false, upAt4990: false, endedBefore700: false, killedGoneMs: null, strayExit: false, transcriptWhole: null, leftovers: [], screenReads: 0, logged: 0, appSettings }
  const pane = new Terminal({ cols: COLS, rows: ROWS, scrollback: 500, allowProposedApi: true })
  const term = spawnPty(BIN, ['--settings', settingsFile], d.work, env)
  spawnedTerms.push(term)
  let exitedAt: number | null = null
  let exitCode: number | null = null
  pane.onData((x) => { try { term.write(x) } catch { /* ended */ } })
  term.onData((x) => pane.write(x))
  term.onExit((e) => { exitedAt = now(); exitCode = e.exitCode })
  const type = async (s: string): Promise<void> => { try { term.write(s) } catch { /* ended */ } }
  const submit = async (line: string): Promise<void> => { await type(line); await sleep(300); await type('\r') }
  const until = async (pred: (t: string) => boolean, label: string, ms: number): Promise<string | null> => {
    const started = now()
    const used = new Map<string, number>()
    for (;;) {
      await sleep(150)
      if (exitedAt !== null) return `ended before ${label}`
      await settled(pane)
      const t = rowsOf(pane).join('\n')
      if (pred(t)) return null
      for (const r of START_RULES) {
        const u = used.get(r.label) ?? 0
        if (r.re.test(t) && u < 3) { used.set(r.label, u + 1); for (const key of r.keys) { await type(key); await sleep(250) } await sleep(800); break }
      }
      if (now() - started > ms) return `${label} not within ${ms} ms`
    }
  }
  const idleAtPrompt = (t: string): boolean => READY.test(t) && !BUSY.test(t)
  try {
    let why = await until(idleAtPrompt, 'the first prompt', 60_000)
    if (why) { out.couldNot = why; return out }
    await sleep(800)
    await submit(`qx hello ${runId}`)
    why = await until((t) => idleAtPrompt(t) && events.some((e) => e.kind === 'hello' && e.run === runId) && /qx ok hello/.test(t), 'the hello turn', 30_000)
    if (why) { out.couldNot = why; return out }
    await sleep(1200)
    if (state === 'bg') {
      const eventsAtBg = events.length
      await submit(`qx bg ${runId}`)
      why = await until((t) => idleAtPrompt(t) && events.slice(eventsAtBg).some((e) => e.kind === 'result') && /shell still running|1 shell/i.test(t), 'the background shell started', 30_000)
      if (why) { out.couldNot = why; return out }
      await sleep(2000)
    }
    const eventsBefore = events.length

    // The quit: the app's own keys through the app's own module, over a run whose screen read is this pane. The pane's
    // screen is never read by the quit (screenReads stays 0), and nothing is written but the package's keys.
    let screenReads = 0
    const writes: string[] = []
    const proc = { write: (data: string) => { writes.push(data); term.write(data) }, screenRead: () => { screenReads++; return heldRows(pane) } } as unknown as IPty
    let current: IPty | undefined = proc
    portsRun = (id) => (id === SID ? current : undefined)
    h.keys = [...createClaudePackage().session.exitKeys]
    h.logs.length = 0
    const t0 = now()
    sendExitKeys(SID, proc, 'claude')
    const look = (): Promise<boolean> => settled(pane).then(() => questionShown(rowsOf(pane)))
    setTimeout(() => { void look().then((q) => { out.endedBefore700 = exitedAt !== null; out.questionAt700 = q }) }, 700)
    setTimeout(() => { void look().then((q) => { out.questionAt4900 = q }) }, CAP_MS - 100)
    setTimeout(() => { out.upAt4990 = exitedAt === null }, CAP_MS - 10)
    while (exitedAt === null && now() - t0 < CAP_MS) await sleep(25)
    out.goneMs = exitedAt !== null ? exitedAt - t0 : null
    out.exitCode = exitCode
    // The cap: gracefulExitPty kills a tab that has not ended at 5 s. Here the kill is the file's own, through node-pty.
    if (exitedAt === null) {
      const killedAt = now()
      try { term.kill() } catch { /* gone */ }
      while (exitedAt === null && now() - killedAt < 2000) await sleep(25)
      out.killedGoneMs = exitedAt !== null ? exitedAt - killedAt : null
    }
    current = undefined
    out.writes = writes
    out.screenReads = screenReads
    out.logged = h.logs.filter((l) => l.includes(SID)).length
    await sleep(2000)
    out.strayExit = events.slice(eventsBefore).some((e) => e.turn && e.exitText)
    if (state === 'bg') {
      const after = await listProcesses()
      out.leftovers = after.filter((p) => new RegExp(`\\bsleep(\\.exe)?\\b.*\\b${SLEEP_SECONDS}\\b`).test(p.cmd)).map((p) => `${p.name} ${p.pid}`)
      console.log(`QUIT-EXIT leftovers: ${JSON.stringify(out.leftovers)}`)
    }
    const files: string[] = []
    const projDir = path.join(d.claude, 'projects')
    try { for (const sub of fs.readdirSync(projDir)) for (const f of fs.readdirSync(path.join(projDir, sub))) if (f.endsWith('.jsonl')) files.push(path.join(projDir, sub, f)) } catch { /* none */ }
    files.sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)
    if (files[0]) {
      const text = fs.readFileSync(files[0], 'utf8')
      const lines = text.split('\n').filter(Boolean)
      let whole = text.endsWith('\n')
      try { JSON.parse(lines[lines.length - 1] ?? '') } catch { whole = false }
      out.transcriptWhole = whole
    }
    return out
  } finally {
    if (exitedAt === null) { try { term.kill() } catch { /* gone */ } }
    try { pane.dispose() } catch { /* gone */ }
    try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 }) } catch { /* a leftover folder in the worker's own temp folder is harmless */ }
  }
}

let portsRun: (id: string) => IPty | undefined = () => undefined
const results: Record<string, unknown> = {}
const report = (state: Case, r: QuitRun): void => {
  results[state] = r
  console.log(`QUIT-EXIT ${state}: ${JSON.stringify(r)}`)
  if (OUT_FILE) { try { fs.writeFileSync(OUT_FILE, JSON.stringify({ version, results }, null, 2)) } catch { /* the console has it */ } }
}

describe.skipIf(!LIVE)('the quit types no answer to Claude Code\'s background work question (real CLI, Windows)', () => {
  beforeAll(async () => {
    setSessionInputPorts({ write: () => {}, run: (id) => portsRun(id), tmuxWrapped: () => false, providerOf: () => 'claude', isAskSession: () => false })
    version = (execFileSync(BIN, ['--version'], { encoding: 'utf8', timeout: 30_000, windowsHide: true }).match(/\d+\.\d+\.\d+/) ?? [''])[0]
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    port = (server.address() as { port: number }).port
    console.log(`QUIT-EXIT: Claude Code ${version}, node ${process.version}, stand-in 127.0.0.1:${port}`)
  }, 60_000)

  afterAll(async () => {
    for (const t of spawnedTerms) { try { t.kill() } catch { /* gone */ } }
    server.close()
    server.closeAllConnections?.()
  })

  it('idle: it ends by itself inside 2 s with code 0, after the three keys and no screen read', async () => {
    const r = await quitFrom('idle')
    report('idle', r)
    expect(r.couldNot, 'the state was reached').toBeUndefined()
    expect(r.writes, 'the three keys and nothing else').toEqual(THREE_KEYS)
    expect(r.screenReads, 'the screen was not read').toBe(0)
    expect(r.goneMs, 'ended').not.toBeNull()
    expect(r.goneMs as number).toBeLessThan(2000)
    expect(r.exitCode).toBe(0)
    expect(r.strayExit, 'no /exit reached the model').toBe(false)
    expect(r.transcriptWhole, 'the conversation is whole').toBe(true)
  }, CASE_MS)

  it('a background shell running: the three keys, no answer to the question, no screen read; the question stays up to the cap, and the cap\'s kill ends the tab', async () => {
    const r = await quitFrom('bg')
    report('bg', r)
    expect(r.couldNot, 'the state was reached').toBeUndefined()
    expect(r.appSettings, 'run with the app\'s status line and hook set').toBe(true)
    expect(r.writes, 'the three keys and nothing else: no Enter for the question').toEqual(THREE_KEYS)
    expect(r.screenReads, 'the screen was not read').toBe(0)
    expect(r.logged, 'the quit wrote no line for it').toBe(0)
    expect(r.endedBefore700, 'still up, asking, 700 ms into the quit').toBe(false)
    expect(r.questionAt700, 'the question is on the screen at 700 ms').toBe(true)
    expect(r.questionAt4900, 'and still at 4,900 ms: nothing answered it').toBe(true)
    expect(r.upAt4990, 'the tab is still up just before the cap').toBe(true)
    expect(r.goneMs, 'not ended by itself within the cap').toBeNull()
    expect(r.killedGoneMs, 'the cap\'s kill ends it within 2 s').not.toBeNull()
    expect(r.strayExit, 'no /exit reached the model').toBe(false)
    expect(r.transcriptWhole, 'the conversation is whole').toBe(true)
  }, CASE_MS)
})
