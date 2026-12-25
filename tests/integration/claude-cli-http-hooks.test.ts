// HOST QUARANTINE: starts the REAL Claude Code CLI against loopback stand-ins, and a real session helper holder that it then kills. [CI] only -- never run on the owner's machine.
//
// 2.1.3-beta.43 (ADR-061), for ci.yml's `claude-conformance` job only, at the app's floor and at the newest version the leg asked for. Two
// questions, asked of the real things before the app writes a held session an http hook:
//   A. How the CLI sends one: the request head and the body's framing as a listener reads them off the socket, what a 401, a closed, an absent
//      or a silent listener do to the tool call, and whether an environment that names a proxy sends the loopback request through that proxy.
//   B. Whether a session's program ends when its holder is killed hard: the helper's stand-in program and the CLI itself, started directly and
//      from a shell it is typed into (as the app starts it), at its prompt and while it waits for a hook's answer; and in what time.
// Every answer is printed on a "[claude-http-hooks]" line. It fails only for what the app stands on: a request the holder's listener would
// refuse (helper/src/hook_http.rs), a tool call that did not run, a loopback hook sent through a proxy, a program that outlives its holder.
//   C. The app's own shape, through a real holder: its port asked with hook.listen, a settings file whose two tool events are posted to it
//      and whose other kinds run its hook mode, one tool call and one subagent's against a model stand-in: the events arrive at the app's
//      connection and the CLI notes no failed hook.
// Nothing is signed in: a made-up key, a model stand-in on the loopback, folders of each run's own.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, beforeAll, vi } from 'vitest'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { HolderConnection } from '../../src/main/session-helper/connection'
import { HELPER_HOOK_KINDS, helperOs, readRecord, type HolderRecord, type HookEventFrame } from '../../src/main/session-helper/protocol'
import { claudeHookKinds, helperHooksBlockFor } from '../../src/main/hooks/helper-hook-commands'
import { endIfImage, endSpawned } from '../helpers/started-processes'

const BIN = process.env.CCC_CLAUDE_CONFORMANCE_BIN ?? ''
const HELPER = process.env.CCC_HOLDER_BIN ?? ''
const FAKE = process.env.CCC_FAKE_CLI_BIN ?? ''
const LIVE = BIN.length > 0
const HOLD = LIVE && HELPER.length > 0 && FAKE.length > 0
const WIN = process.platform === 'win32'
const API_KEY = 'sk-ant-p20-probe-made-up-not-a-real-key-0000'
/** A made-up token in the listener's shape: 64 hex characters. */
const TOKEN = 'a1'.repeat(32)
const FOLDER = 'ccc-claude-http-hooks-'
const RUN_MS = 60_000
/** How long a killed holder's program is given before it is said to live on. */
const GONE_MS = 30_000
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const say = (line: string): void => { console.log(`[claude-http-hooks] ${line}`) }
/** A synchronous call stops this process's own clock and its console: a line
 *  written straight to the output before and after each says which one was
 *  under way when a run hangs. */
function noted<T>(what: string, call: () => T): T {
  const line = (word: string): void => { try { fs.writeSync(1, `[claude-http-hooks] ${word} ${what}\n`) } catch { /* a full pipe: the line is lost, the call is not */ } }
  line('before')
  const out = call()
  line('after')
  return out
}

const standIn = createRequire(path.join(__dirname, 'x.cjs'))('../../helper/probes/p20-model-stand-in.cjs') as {
  createModelStandIn(o: { onEvent: (e: Record<string, unknown>) => void }): { listen(): Promise<number>; close(): Promise<void> }
  FILE_MARKER: string
  FILE_NAME: string
}

let version = ''

// -- a listener that reads the request off the socket, so what is said of it is what was sent --------------------------------
type Answer = 'ok' | '401' | 'close' | 'silent'
interface Seen { line: string; headers: Record<string, string>; bytes: number; event: string }

async function listener(answer: Answer): Promise<{ port: number; seen: Seen[]; close(): Promise<void> }> {
  const seen: Seen[] = []
  const socks = new Set<net.Socket>()
  const server = net.createServer((sock) => {
    socks.add(sock)
    sock.on('close', () => socks.delete(sock))
    sock.on('error', () => {})
    let got = Buffer.alloc(0)
    let done = false
    let continued = false
    sock.on('data', (d) => {
      if (done) return
      got = Buffer.concat([got, d as Buffer])
      const end = got.indexOf('\r\n\r\n')
      if (end < 0) return
      const [line, ...rest] = got.subarray(0, end).toString('latin1').split('\r\n')
      const headers: Record<string, string> = {}
      for (const h of rest) headers[h.slice(0, h.indexOf(':')).toLowerCase()] = h.slice(h.indexOf(':') + 1).trim()
      const body = got.subarray(end + 4)
      if (/100-continue/i.test(headers.expect ?? '') && body.length === 0 && !continued) { continued = true; sock.write('HTTP/1.1 100 Continue\r\n\r\n'); return }
      const chunked = /chunked/i.test(headers['transfer-encoding'] ?? '')
      if (chunked ? !body.includes('0\r\n\r\n') : body.length < Number(headers['content-length'] ?? '0')) return
      done = true
      seen.push({ line, headers, bytes: body.length, event: /"hook_event_name"\s*:\s*"(\w+)"/.exec(body.toString('utf8'))?.[1] ?? 'unreadable' })
      if (answer === 'ok') sock.end('HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
      else if (answer === '401') sock.end('HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
      else if (answer === 'close') sock.destroy()
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  return {
    port: (server.address() as net.AddressInfo).port,
    seen,
    close: () => new Promise<void>((r) => { for (const s of socks) s.destroy(); server.close(() => r()) }),
  }
}

/** A port on the loopback with nothing listening. */
async function deadPort(): Promise<number> {
  const l = await listener('ok')
  await l.close()
  return l.port
}

/** A proxy that passes everything on and says what it was asked for: absolute-form requests and CONNECTs. */
async function proxy(): Promise<{ port: number; asked: string[]; close(): Promise<void> }> {
  const asked: string[] = []
  const socks = new Set<net.Socket>()
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://not-named')
    asked.push(`${req.method} ${url.pathname}`)
    const headers = { ...req.headers }
    delete headers['proxy-connection']
    const up = http.request({ host: url.hostname, port: url.port, method: req.method, path: url.pathname + url.search, headers }, (r) => { res.writeHead(r.statusCode ?? 502, r.headers); r.pipe(res) })
    up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end() })
    req.pipe(up)
  })
  server.on('connect', (req, client, head) => {
    asked.push(`CONNECT ${String(req.url).replace(/:\d+$/, '')}`)
    const [host, port] = String(req.url).split(':')
    const up = net.connect(Number(port), host, () => { client.write('HTTP/1.1 200 Connection Established\r\n\r\n'); up.write(head); up.pipe(client); client.pipe(up) })
    up.on('error', () => client.destroy())
    client.on('error', () => up.destroy())
  })
  server.on('connection', (s) => { socks.add(s); s.on('close', () => socks.delete(s)) })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  return {
    port: (server.address() as net.AddressInfo).port,
    asked,
    close: () => new Promise<void>((r) => { for (const s of socks) s.destroy(); server.close(() => r()) }),
  }
}

// -- one run's folders, settings and environment -----------------------------------------------------------------------------
interface Folders { root: string; work: string; home: string; claude: string; file: string }

function folders(lines = 1): Folders {
  // By the real (long) name: a file under a Windows 8.3 short name reads as outside the working folder, and the CLI asks leave to read it.
  const root = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), FOLDER))
  const work = path.join(root, 'work')
  const home = path.join(root, 'home')
  const claude = path.join(root, 'claude')
  for (const d of [work, home, claude]) fs.mkdirSync(d)
  fs.writeFileSync(path.join(home, '.zshrc'), '')
  const file = path.join(work, standIn.FILE_NAME)
  fs.writeFileSync(file, `${standIn.FILE_MARKER}\n${`${'x'.repeat(90)}\n`.repeat(lines - 1)}`)
  const project = { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true, projectOnboardingSeenCount: 1, allowedTools: [] as string[] }
  fs.writeFileSync(path.join(claude, '.claude.json'), JSON.stringify({
    hasCompletedOnboarding: true, lastOnboardingVersion: version, theme: 'dark', numStartups: 3, autoUpdates: false, hasAcknowledgedCostThreshold: true,
    customApiKeyResponses: { approved: [API_KEY.slice(-20)], rejected: [] },
    projects: { [work]: project, [work.replace(/\\/g, '/')]: project },
  }))
  return { root, work, home, claude, file }
}

function drop(root: string): void {
  if (!path.basename(root).startsWith(FOLDER)) return
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch { /* a leftover temp folder is harmless */ }
}

/** The two tool events as http entries, the shape the app would write them in. */
function httpHooks(port: number, timeout: number): Record<string, unknown> {
  const one = [{ matcher: '', hooks: [{ type: 'http', url: `http://127.0.0.1:${port}/event`, headers: { 'X-CCC-Hook-Token': TOKEN }, timeout }] }]
  return { PreToolUse: one, PostToolUse: one }
}

/** The run's environment: no variable of the runner's that names a proxy, a key or a Claude folder reaches it. */
function cliEnv(f: Folders, modelPort: number, extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {}
  // One spelling of each name: on Windows a name is one variable whatever its case, and a holder refuses a launch that gives it twice.
  for (const k of ['PATH', 'PATHEXT', 'SystemRoot', 'windir', 'ComSpec', 'SystemDrive', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramData', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'LC_ALL']) {
    if (process.env[k] !== undefined) env[k] = process.env[k] as string
  }
  const gitBash = WIN ? ['C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files (x86)\\Git\\bin\\bash.exe'].find((p) => fs.existsSync(p)) : undefined
  return {
    ...env, HOME: f.home, USERPROFILE: f.home, APPDATA: f.home, LOCALAPPDATA: f.home, ZDOTDIR: f.home, CLAUDE_CONFIG_DIR: f.claude,
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${modelPort}`, ANTHROPIC_API_KEY: API_KEY,
    DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    ...(gitBash ? { CLAUDE_CODE_GIT_BASH_PATH: gitBash } : {}), ...extra,
  }
}

/** What the CLI's own transcript says of its hooks: one word for each, with the first of what it kept of a failure. */
function hookNotes(claudeDir: string): string[] {
  const notes = new Map<string, number>()
  const projects = path.join(claudeDir, 'projects')
  if (!fs.existsSync(projects)) return []
  for (const p of fs.readdirSync(projects)) {
    for (const name of fs.readdirSync(path.join(projects, p)).filter((n) => n.endsWith('.jsonl'))) {
      for (const line of fs.readFileSync(path.join(projects, p, name), 'utf8').split('\n')) {
        let a: Record<string, unknown> | undefined
        try { a = (JSON.parse(line) as { attachment?: Record<string, unknown> }).attachment } catch { a = undefined }
        if (!a || !String(a.type).startsWith('hook')) continue
        const why = String(a.stderr ?? a.message ?? a.content ?? '').slice(0, 100)
        const note = `${String(a.type)} ${String(a.hookEvent ?? '')}${why && why !== '[object Object]' ? ` ${JSON.stringify(why)}` : ''}`
        notes.set(note, (notes.get(note) ?? 0) + 1)
      }
    }
  }
  return [...notes].map(([n, c]) => `${c} x ${n}`)
}

/** One tool call in print mode. `held`: from the model's tool call to the result coming back, hooks included. */
async function printRun(o: { hooks: Record<string, unknown>; env?: Record<string, string>; settingsEnv?: Record<string, string>; lines?: number }): Promise<{ ran: boolean; held: number; notes: string[]; printed: string }> {
  const events: Array<Record<string, unknown>> = []
  const model = standIn.createModelStandIn({ onEvent: (e) => { events.push(e) } })
  const f = folders(o.lines)
  try {
    const port = await model.listen()
    const settings = path.join(f.root, 'settings.json')
    fs.writeFileSync(settings, JSON.stringify({ hooks: o.hooks, ...(o.settingsEnv ? { env: o.settingsEnv } : {}) }))
    const out = path.join(f.root, 'out.txt')
    const fd = fs.openSync(out, 'w')
    try {
      const child = spawn(BIN, ['-p', `p20 tool conf1 t1: read ${f.file}`, '--settings', settings], { cwd: f.work, stdio: ['ignore', fd, fd], env: cliEnv(f, port, o.env), windowsHide: true, shell: false })
      const ended = new Promise<void>((resolve) => { child.once('exit', () => resolve()); child.once('error', () => resolve()) })
      if (!(await Promise.race([ended.then(() => true), sleep(RUN_MS).then(() => false)])) && !(await endSpawned(child, 5_000))) child.kill('SIGKILL')
    } finally {
      fs.closeSync(fd)
    }
    const sent = events.find((e) => e.ev === 'tool-call-sent')
    const result = events.find((e) => e.ev === 'request' && e.kind === 'result')
    return { ran: result?.ran === true, held: sent && result ? Number(result.t) - Number(sent.t) : -1, notes: hookNotes(f.claude), printed: fs.readFileSync(out, 'utf8').slice(0, 300) }
  } finally {
    await model.close().catch(() => {})
    drop(f.root)
  }
}

describe.skipIf(!LIVE)('how the real Claude Code sends an http hook', () => {
  beforeAll(() => {
    version = /\d+\.\d+\.\d+/.exec(noted('claude --version', () => spawnSync(BIN, ['--version'], { encoding: 'utf8', timeout: RUN_MS, windowsHide: true })).stdout ?? '')?.[0] ?? ''
    expect(version, 'claude --version').not.toBe('')
  }, RUN_MS)

  it('sends a request the holder\'s listener takes: POST /event, the address as written, a length, no Origin', async () => {
    for (const [name, lines] of [['a small tool call', 1], ['a large tool result', 1500]] as const) {
      const l = await listener('ok')
      try {
        const r = await printRun({ hooks: httpHooks(l.port, 5), lines })
        say(`${version} ${process.platform} ${name}: tool ran ${r.ran}, held ${r.held} ms, notes ${JSON.stringify(r.notes)}`)
        for (const s of l.seen) say(`${version} ${process.platform} ${name}: ${s.event}: "${s.line}" body ${s.bytes} bytes; headers ${JSON.stringify({ ...s.headers, 'x-ccc-hook-token': s.headers['x-ccc-hook-token'] === TOKEN ? '(as written)' : s.headers['x-ccc-hook-token'] })}`)
        expect(r.ran, r.printed).toBe(true)
        expect(l.seen.map((s) => s.event)).toEqual(['PreToolUse', 'PostToolUse'])
        for (const s of l.seen) {
          expect(s.line).toBe('POST /event HTTP/1.1')
          expect(s.headers.host).toBe(`127.0.0.1:${l.port}`)
          expect(s.headers.origin).toBeUndefined()
          expect(s.headers['transfer-encoding']).toBeUndefined()
          expect(Number(s.headers['content-length'])).toBe(s.bytes)
          expect(s.headers.expect).toBeUndefined()
          expect(s.headers['x-ccc-hook-token']).toBe(TOKEN)
        }
      } finally {
        await l.close()
      }
    }
  }, 3 * RUN_MS)

  it('goes on with the tool when the listener answers 401, closes, is not there or says nothing', async () => {
    for (const way of ['401', 'close', 'absent', 'silent'] as const) {
      const l = way === 'absent' ? null : await listener(way)
      try {
        const r = await printRun({ hooks: httpHooks(l ? l.port : await deadPort(), 5) })
        say(`${version} ${process.platform} listener ${way}: tool ran ${r.ran}, held ${r.held} ms, ${l ? l.seen.length : 0} requests read, notes ${JSON.stringify(r.notes)}, printed ${JSON.stringify(r.printed.slice(0, 120))}`)
        expect(r.ran, `${way}: ${r.printed}`).toBe(true)
      } finally {
        await l?.close()
      }
    }
  }, 6 * RUN_MS)

  it('sends no hook to the loopback through a proxy, whatever the environment or the settings file names', async () => {
    const ways: Array<{ name: string; env?: (p: string) => Record<string, string>; settings?: (p: string) => Record<string, string> }> = [
      { name: 'HTTP_PROXY', env: (p) => ({ HTTP_PROXY: p }) },
      { name: 'http_proxy', env: (p) => ({ http_proxy: p }) },
      { name: 'HTTPS_PROXY', env: (p) => ({ HTTPS_PROXY: p }) },
      { name: 'https_proxy', env: (p) => ({ https_proxy: p }) },
      { name: 'ALL_PROXY', env: (p) => ({ ALL_PROXY: p }) },
      { name: 'all_proxy', env: (p) => ({ all_proxy: p }) },
      { name: 'HTTP_PROXY, NO_PROXY=127.0.0.1', env: (p) => ({ HTTP_PROXY: p, NO_PROXY: '127.0.0.1' }) },
      { name: 'HTTP_PROXY, no_proxy=127.0.0.1', env: (p) => ({ HTTP_PROXY: p, no_proxy: '127.0.0.1' }) },
      { name: 'HTTP_PROXY, NO_PROXY=localhost', env: (p) => ({ HTTP_PROXY: p, NO_PROXY: 'localhost' }) },
      { name: 'HTTP_PROXY, NO_PROXY=example.invalid,127.0.0.1', env: (p) => ({ HTTP_PROXY: p, NO_PROXY: 'example.invalid,127.0.0.1' }) },
      { name: 'HTTP_PROXY, NO_PROXY=*', env: (p) => ({ HTTP_PROXY: p, NO_PROXY: '*' }) },
      { name: 'HTTP_PROXY, NO_PROXY=127.0.0.0/8', env: (p) => ({ HTTP_PROXY: p, NO_PROXY: '127.0.0.0/8' }) },
      { name: 'HTTP_PROXY, NO_PROXY=other.invalid, no_proxy=127.0.0.1', env: (p) => ({ HTTP_PROXY: p, NO_PROXY: 'other.invalid', no_proxy: '127.0.0.1' }) },
      { name: 'the settings file\'s env HTTP_PROXY', settings: (p) => ({ HTTP_PROXY: p }) },
      { name: 'the settings file\'s env HTTPS_PROXY', settings: (p) => ({ HTTPS_PROXY: p }) },
    ]
    for (const way of ways) {
      const l = await listener('ok')
      const px = await proxy()
      try {
        const at = `http://127.0.0.1:${px.port}`
        const r = await printRun({ hooks: httpHooks(l.port, 5), env: way.env?.(at), settingsEnv: way.settings?.(at) })
        const hooks = px.asked.filter((a) => a.endsWith('/event')).length
        const model = px.asked.filter((a) => a.includes('/v1/')).length
        say(`${version} ${process.platform} ${way.name}: ${hooks} of the hook requests and ${model} of the model's went through the proxy (${px.asked.filter((a) => a.startsWith('CONNECT')).length} CONNECT); ${l.seen.length} hook requests reached the listener; tool ran ${r.ran}, held ${r.held} ms`)
        expect(r.ran, `${way.name}: ${r.printed}`).toBe(true)
        // What the app stands on: it writes an http hook whatever proxy the session names, so the token and the tool's input never leave this computer.
        expect(hooks, `${way.name}: the hook requests sent through the proxy`).toBe(0)
        expect(l.seen.length, `${way.name}: the hook requests the listener read`).toBe(2)
      } finally {
        await l.close()
        await px.close()
      }
    }
  }, 16 * RUN_MS)
})

// -- the holder killed hard ----------------------------------------------------------------------------------------------------
interface Proc { pid: number; ppid: number; name: string; born: number }

/** Every process under `root`, read once. A parent id outlives its owner on Windows and is handed out again, so a process born
 *  before the one that now holds that id is no child of it (on Unix an orphan is given a new parent, and `born` stays 0). */
function under(root: number): Proc[] {
  let all: Proc[]
  if (WIN) {
    const r = noted('the process list (PowerShell)', () => spawnSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,@{n='Born';e={if($_.CreationDate){$_.CreationDate.ToFileTimeUtc()}else{0}}} | ConvertTo-Json -Compress"], { encoding: 'utf8', timeout: 60_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }))
    all = (JSON.parse(r.stdout) as Array<{ ProcessId: number; ParentProcessId: number; Name: string; Born: number }>).map((p) => ({ pid: p.ProcessId, ppid: p.ParentProcessId, name: p.Name, born: p.Born }))
  } else {
    const r = noted('the process list (ps)', () => spawnSync('ps', ['-A', '-o', 'pid=,ppid=,comm='], { encoding: 'utf8', timeout: 60_000, maxBuffer: 16 * 1024 * 1024 }))
    all = r.stdout.split('\n').map((l) => /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(l)).filter((m) => m !== null).map((m) => ({ pid: Number(m![1]), ppid: Number(m![2]), name: path.basename(m![3].trim()), born: 0 }))
  }
  const out: Proc[] = []
  const from = [root]
  while (from.length > 0) {
    const at = from.shift() as number
    const since = all.find((p) => p.pid === at)?.born ?? 0
    for (const p of all) if (p.ppid === at && p.born >= since && p.pid !== root && !out.some((x) => x.pid === p.pid)) { out.push(p); from.push(p.pid) }
  }
  return out
}

/** Whether `pid` still runs (signal 0 only asks; on Unix an ended one not yet collected does not run). */
function alive(pid: number): boolean {
  try { process.kill(pid, 0) } catch { return false }
  return WIN || !noted(`the state of process ${pid} (ps)`, () => spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8', timeout: 30_000 })).stdout.trim().startsWith('Z')
}

/** Screen output as words, for a failure's message. */
const words = (s: string): string => s.replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '').replace(/\u001b\[[0-9;?<>=]*[ -/]*[@-~]/g, ' ').replace(/\s+/g, ' ')

interface Started { holder: ChildProcess; conn: HolderConnection; record: HolderRecord; events: HookEventFrame[]; screen(): string }

/** `posted`: the holder is started so that it may open its tool events port, asked before the launch as the app asks it, and the address
 *  is handed to `posted` (which writes the settings file the launch names). */
async function hold(f: Folders, argv: string[], env: Record<string, string>, posted?: (at: { port: number; token: string }, sid: string, store: string) => void, filed?: (sid: string, store: string) => void): Promise<Started> {
  const sid = `agk${randomBytes(10).toString('hex')}`
  const store = path.join(f.root, 'store')
  // In the foreground: the holder is this test's own child, so it is ended through its handle.
  const holder = spawn(HELPER, ['hold', '--store', store, '--session', sid, '--label', 'probe', ...(posted ? ['--hook-port'] : [])], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
  let errors = ''
  holder.stderr?.on('data', (d) => { errors += String(d) })
  try {
    let record: HolderRecord | null = null
    for (let i = 0; i < 200 && !record; i++) {
      await sleep(100)
      try { record = readRecord(JSON.parse(fs.readFileSync(path.join(store, `${sid}.json`), 'utf8')), helperOs()) } catch { record = null }
    }
    if (!record) throw new Error(`the holder wrote no record: ${errors.slice(0, 400)}`)
    const conn = await HolderConnection.open({ record, os: helperOs(), checkEndpointFolder: () => null, helloTimeoutMs: 20_000, replyTimeoutMs: 30_000, ...(posted || filed ? { hooks: true } : {}), ...(posted ? { hookHttp: true } : {}) })
    const events: HookEventFrame[] = []
    conn.on('event', (e) => { events.push(e) })
    if (posted) posted(await conn.hookListen(), sid, store)
    filed?.(sid, store)
    let screen = ''
    conn.on('output', (b: Buffer) => {
      const text = b.toString('utf8')
      screen = (screen + text).slice(-20_000)
      // The two questions a terminal is asked at a start, answered as one would.
      if (text.includes('\u001b[6n')) conn.sendInput(Buffer.from('\u001b[1;1R'))
      if (text.includes('\u001b[c')) conn.sendInput(Buffer.from('\u001b[?1;2c'))
    })
    await conn.request({ t: 'term.launch', argv, cwd: f.work, env: { ...env, TERM: 'xterm-256color' }, cols: 120, rows: 40 })
    await conn.request({ t: 'term.attach', from: 0 })
    return { holder, conn, record, events, screen: () => screen }
  } catch (err) {
    // A start that failed leaves no holder behind.
    holder.kill('SIGKILL')
    throw err
  }
}

async function until(pred: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms
  while (!pred()) {
    if (Date.now() > end) return false
    await sleep(200)
  }
  return true
}

/** The shell a session's line is typed into here, and how it quotes one word of it. */
const SHELL = WIN ? [path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), '-NoLogo', '-NoProfile']
  : [process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash', '-l']
const typedLine = (parts: string[]): string => `${WIN ? '& ' : ''}${parts.map((w) => `'${w}'`).join(' ')}`

interface Case {
  name: string
  program: 'stand-in' | 'asleep' | 'cli'
  shell: boolean
  /** The CLI only: `idle` at its prompt after one tool call; `waiting` for a hook's answer. */
  when?: 'idle' | 'waiting'
}

const CASES: Case[] = [
  { name: 'the stand-in program, started directly', program: 'stand-in', shell: false },
  { name: 'the stand-in program, typed into a shell', program: 'stand-in', shell: true },
  { name: 'a stand-in that never reads its terminal', program: 'asleep', shell: false },
  { name: 'Claude Code started directly, at its prompt', program: 'cli', shell: false, when: 'idle' },
  { name: 'Claude Code started directly, waiting for a hook', program: 'cli', shell: false, when: 'waiting' },
  { name: 'Claude Code typed into a shell, at its prompt', program: 'cli', shell: true, when: 'idle' },
  { name: 'Claude Code typed into a shell, waiting for a hook', program: 'cli', shell: true, when: 'waiting' },
]

describe.skipIf(!HOLD)('a session\'s program ends when its holder is killed hard', () => {
  beforeAll(() => {
    version = /\d+\.\d+\.\d+/.exec(noted('claude --version', () => spawnSync(BIN, ['--version'], { encoding: 'utf8', timeout: RUN_MS, windowsHide: true })).stdout ?? '')?.[0] ?? ''
  }, RUN_MS)

  it.each(CASES)('$name', async (c) => {
    const f = folders()
    const events: Array<Record<string, unknown>> = []
    const model = standIn.createModelStandIn({ onEvent: (e) => { events.push(e) } })
    const l = await listener(c.when === 'waiting' ? 'silent' : 'ok')
    let s: Started | null = null
    let procs: Proc[] = []
    try {
      const port = await model.listen()
      const settings = path.join(f.root, 'settings.json')
      fs.writeFileSync(settings, JSON.stringify({ hooks: httpHooks(l.port, 120) }))
      const argv = c.program === 'cli' ? [BIN, '--permission-mode', 'default', '--settings', settings, `p20 tool kill1 t1: read ${f.file}`] : c.program === 'asleep' ? [FAKE, '--sleep', '600'] : [FAKE]
      s = await hold(f, c.shell ? SHELL : argv, cliEnv(f, port))
      const started = s
      if (c.shell) {
        let last = ''
        let quiet = 0
        await until(() => { const now = started.screen(); quiet = now === last && now !== '' ? quiet + 1 : 0; last = now; return quiet >= 8 }, 45_000)
        started.conn.sendInput(Buffer.from(`${typedLine(argv)}\r`))
      }
      const ready = c.program === 'stand-in' ? () => words(started.screen()).includes('FAKE-CLI READY')
        : c.program === 'asleep' ? () => true
          : c.when === 'waiting' ? () => l.seen.length > 0
            : () => events.some((e) => e.ev === 'request' && e.kind === 'result')
      expect(await until(ready, RUN_MS), `${c.name} never got ready; the screen: ${words(started.screen()).slice(-600)}`).toBe(true)
      await sleep(c.program === 'cli' ? 3_000 : 500)
      procs = under(started.holder.pid as number)
      // The program by its place, not its name: the holder's own child, or the child of the shell it was typed into (on Windows the holder's console host is no program).
      const child = (of: number | undefined): Proc | undefined => procs.find((p) => p.ppid === of && !/^(conhost|openconsole)(\.exe)?$/i.test(p.name))
      const program = c.shell ? child(child(started.holder.pid)?.pid) : child(started.holder.pid)
      expect(program, `the program is not under the holder: ${procs.map((p) => p.name).join(', ')}`).toBeDefined()
      const at = Date.now()
      started.holder.kill('SIGKILL')
      const gone = new Map<number, number>()
      await until(() => {
        for (const p of procs) if (!gone.has(p.pid) && !alive(p.pid)) gone.set(p.pid, Date.now() - at)
        return gone.size === procs.length
      }, GONE_MS)
      const told = (p: Proc): string => `${p.name} ${gone.has(p.pid) ? `ended within ${gone.get(p.pid)} ms` : `STILL RUNS after ${GONE_MS} ms`}`
      say(`${version} ${process.platform} holder killed, ${c.name}: ${told(program as Proc)}; with it: ${procs.filter((p) => p !== program).map(told).join(', ') || 'nothing else'}`)
      expect(gone.has((program as Proc).pid), `${c.name}: the program outlived its holder`).toBe(true)
    } finally {
      s?.conn.close()
      if (s && s.holder.exitCode === null && s.holder.signalCode === null) await endSpawned(s.holder, 5_000)
      for (const p of procs) if (alive(p.pid) && !/^node(\.exe)?$/i.test(p.name)) await endIfImage(p.pid, p.name).catch(() => false)
      await l.close()
      await model.close().catch(() => {})
      drop(f.root)
    }
  }, 4 * RUN_MS)
})

// -- the app's own shape, through a real holder ---------------------------------------------------------------------------------
/** One event posted to a holder's port, as the CLI posts it; the answer's status. */
function postEvent(at: { port: number; token: string }, body: string): Promise<number | undefined> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: at.port, method: 'POST', path: '/event', agent: false, headers: { 'X-CCC-Hook-Token': at.token, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)) })
    req.on('error', reject)
    req.end(body)
  })
}

/** A model stand-in for one conversation with a tool call of its own and one of a subagent's: it reads the file, then starts an agent that
 *  reads it too, then says it is done. */
function toolAndAgentModel(file: string): http.Server {
  type Block = { type?: string; text?: string; tool_use_id?: string; name?: string; input?: unknown; id?: string }
  let n = 0
  return http.createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      const route = (req.url ?? '').split('?')[0]
      if (route === '/v1/messages/count_tokens') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"input_tokens":1}'); return }
      if (req.method !== 'POST' || route !== '/v1/messages') { res.writeHead(404); res.end('{}'); return }
      let body: { model?: string; stream?: boolean; tools?: Array<{ name?: string }>; messages?: Array<{ role?: string; content?: unknown }> } = {}
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { body = {} }
      const blocks = (c: unknown): Block[] => (typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? (c as Block[]) : [])
      const tools = (body.tools ?? []).map((x) => String(x.name ?? ''))
      const last = blocks([...(body.messages ?? [])].reverse().find((m) => m.role === 'user')?.content)
      const done = last.find((b) => b.type === 'tool_result')?.tool_use_id
      const asked = last.map((b) => b.text ?? '').join('\n')
      const call = (id: string, name: string, input: unknown): Block => ({ type: 'tool_use', id, name, input })
      const say = (text: string): Block => ({ type: 'text', text })
      const agent = tools.find((x) => x === 'Agent' || x === 'Task')
      const block: Block = tools.length === 0 ? say('ok')
        : done === 'toolu_hk_read' && agent ? call('toolu_hk_agent', agent, { description: 'hk helper', prompt: 'hk subagent', subagent_type: 'general-purpose' })
          : done !== undefined ? say('hk done')
            : asked.includes('hk subagent') ? call('toolu_hk_sub', 'Read', { file_path: file })
              : asked.includes('hk main') ? call('toolu_hk_read', 'Read', { file_path: file })
                : say('ok')
      const stop = block.type === 'tool_use' ? 'tool_use' : 'end_turn'
      const message = { id: `msg_hk_${++n}`, type: 'message', role: 'assistant', model: body.model ?? 'hk', stop_sequence: null }
      if (body.stream !== true) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ...message, content: [block], stop_reason: stop, usage: { input_tokens: 10, output_tokens: 1 } }))
        return
      }
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
      const sse = (event: string, data: unknown): void => { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`) }
      sse('message_start', { type: 'message_start', message: { ...message, content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 1 } } })
      if (block.type === 'text') {
        sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
        sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: block.text } })
      } else {
        sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: block.id, name: block.name, input: {} } })
        sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } })
      }
      sse('content_block_stop', { type: 'content_block_stop', index: 0 })
      sse('message_delta', { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 10 } })
      sse('message_stop', { type: 'message_stop' })
      res.end()
    })
  })
}

describe.skipIf(!HOLD)('a held session\'s tool events by http, through a real holder', () => {
  beforeAll(() => {
    version = /\d+\.\d+\.\d+/.exec(noted('claude --version', () => spawnSync(BIN, ['--version'], { encoding: 'utf8', timeout: RUN_MS, windowsHide: true })).stdout ?? '')?.[0] ?? ''
  }, RUN_MS)

  // An update or a crash of the app: the port is the holder\'s, so a tool call goes on being told while no app is there.
  it('events posted while no app is connected reach the next one, in order and once', async () => {
    const f = folders()
    let s: Started | null = null
    let next: HolderConnection | null = null
    let at: { port: number; token: string } | null = null
    const post = (kind: string, n: number): Promise<number | undefined> => postEvent(at as unknown as { port: number; token: string }, JSON.stringify({ hook_event_name: kind, session_id: 'hk', tool_name: 'Read', tool_use_id: `toolu_hk_${n}` }))
    try {
      s = await hold(f, [FAKE], cliEnv(f, await deadPort()), (p) => { at = p })
      const started = s
      expect(await until(() => words(started.screen()).includes('FAKE-CLI READY'), RUN_MS), words(started.screen()).slice(-600)).toBe(true)
      const before = started.events.length
      started.conn.close()
      await sleep(500)
      const sent: Array<[string, number]> = [['PreToolUse', 1], ['PostToolUse', 1], ['PreToolUse', 2], ['PostToolUse', 2]]
      for (const [kind, n] of sent) expect(await post(kind, n), kind).toBe(200)
      next = await HolderConnection.open({ record: started.record, os: helperOs(), checkEndpointFolder: () => null, helloTimeoutMs: 20_000, replyTimeoutMs: 30_000, hooks: true })
      const got: HookEventFrame[] = []
      next.on('event', (e) => { got.push(e) })
      await next.request({ t: 'term.attach', from: 0 })
      await until(() => got.length >= sent.length, 30_000)
      await sleep(2_000)
      say(`${version} ${process.platform} events posted with no app connected: ${got.map((e) => `${e.kind} #${e.seq}`).join(', ')}`)
      expect(got.map((e) => [e.kind, String(e.payload.tool_use_id)])).toEqual(sent.map(([kind, n]) => [kind, `toolu_hk_${n}`]))
      expect(got.map((e) => e.seq)).toEqual(got.map((_e, i) => got[0].seq + i))
      expect(before).toBe(0)
    } finally {
      next?.close()
      s?.conn.close()
      if (s && s.holder.exitCode === null && s.holder.signalCode === null) await endSpawned(s.holder, 5_000)
      drop(f.root)
    }
  }, 3 * RUN_MS)

  // The settings file the app writes (helper-hook-commands.ts), once with a command for every kind and once with the two tool events posted
  // to the port: the same conversation, so what the CLI starts differs by what it posts. The starts are counted by a script that stands in
  // front of the helper, where the system runs one as a program (Linux and macOS).
  async function conversation(posted: boolean): Promise<{ events: HookEventFrame[]; starts: number | null; notes: string[]; screen: string; over: boolean; written: Record<string, Array<{ hooks: Array<{ type?: string }> }>> }> {
    const f = folders()
    const model = toolAndAgentModel(f.file)
    await new Promise<void>((r) => model.listen(0, '127.0.0.1', () => r()))
    let s: Started | null = null
    try {
      const settings = path.join(f.root, 'settings.json')
      const log = path.join(f.root, 'starts')
      let helperPath = HELPER
      if (!WIN) {
        helperPath = path.join(f.root, 'aicc-helper')
        fs.writeFileSync(helperPath, `#!/bin/sh\necho start >> "${log}"\nexec "${HELPER}" "$@"\n`, { mode: 0o755 })
      }
      let written: Record<string, Array<{ hooks: Array<{ type?: string }> }>> = {}
      const block = (sid: string, store: string, post?: { port: number; token: string }) => {
        const hooks = helperHooksBlockFor({ helperPath, store, sid, launcher: WIN ? 'git-bash' : 'sh', ...(post ? { post } : {}) }, claudeHookKinds(HELPER_HOOK_KINDS, version), version)
        expect(hooks).not.toBeNull()
        written = hooks as typeof written
        fs.writeFileSync(settings, JSON.stringify({ hooks }))
      }
      // Print mode: no dialog stands between the start and the turn. The agent runs in the turn, not behind it.
      const argv = [BIN, '-p', 'hk main', '--settings', settings, '--allowedTools', 'Read']
      const env = cliEnv(f, (model.address() as net.AddressInfo).port, { CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1' })
      if (posted) {
        s = await hold(f, argv, env, (post, sid, store) => block(sid, store, post))
      } else {
        // By command the holder needs no port: the file is written for its session before the launch all the same.
        s = await hold(f, argv, env, undefined, block)
      }
      const started = s
      const over = await until(() => started.events.some((e) => e.kind === 'Stop'), RUN_MS)
      await sleep(2_000)
      const starts = WIN ? null : fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).length : 0
      return { events: started.events, starts, notes: hookNotes(f.claude), screen: words(started.screen()).slice(-600), over, written }
    } finally {
      s?.conn.close()
      if (s && s.holder.exitCode === null && s.holder.signalCode === null) await endSpawned(s.holder, 5_000)
      await new Promise<void>((r) => { model.closeAllConnections(); model.close(() => r()) })
      drop(f.root)
    }
  }
  const kindsOf = (events: HookEventFrame[]): string[] => events.map((e) => `${e.kind}${e.payload.tool_name ? ` ${String(e.payload.tool_name)}` : ''}${e.payload.agent_id ? ' (agent)' : ''}`)

  it('one tool call and one subagent\'s: the events reach the app, the CLI notes no failed hook, and starts no process for them', async () => {
    const byHttp = await conversation(true)
    const byCommand = await conversation(false)
    const kinds = kindsOf(byHttp.events)
    say(`${version} ${process.platform} a real holder, posted: events in order: ${kinds.join(', ')}; notes ${JSON.stringify(byHttp.notes)}`)
    say(`${version} ${process.platform} a real holder: helper processes the CLI started for the same conversation (3 tool calls): ${byCommand.starts ?? 'not counted here'} with a command for every kind, ${byHttp.starts ?? 'not counted here'} with the tool events posted`)
    expect(byHttp.over, `no Stop came; the screen: ${byHttp.screen}`).toBe(true)
    expect(byCommand.over, `no Stop came by command; the screen: ${byCommand.screen}`).toBe(true)
    const agentTool = kinds.find((k) => /^PreToolUse (Agent|Task)$/.test(k))?.split(' ')[1]
    expect(agentTool, kinds.join(', ')).toBeDefined()
    const tool = ['PreToolUse Read', 'PostToolUse Read', `PreToolUse ${agentTool}`, `PostToolUse ${agentTool}`, 'PreToolUse Read (agent)', 'PostToolUse Read (agent)']
    for (const want of tool) expect(kinds.filter((k) => k === want), want).toHaveLength(1)
    for (const want of ['SubagentStart', 'SubagentStop', 'Stop']) expect(byHttp.events.some((e) => e.kind === want), want).toBe(true)
    // The same events came by command, and the file posted only the two tool kinds.
    expect(kindsOf(byCommand.events).filter((k) => /ToolUse/.test(k)).sort()).toEqual([...tool].sort())
    for (const kind of ['PreToolUse', 'PostToolUse']) {
      expect(byHttp.written[kind].flatMap((x) => x.hooks.map((h) => h.type)), kind).toEqual(['http'])
      expect(byCommand.written[kind].flatMap((x) => x.hooks.map((h) => h.type)), kind).toEqual(['command'])
    }
    if (byHttp.starts !== null && byCommand.starts !== null) expect(byCommand.starts - byHttp.starts).toBe(tool.length)
    expect(byHttp.notes.filter((n) => /error|cancel|blocking/i.test(n))).toEqual([])
  }, 3 * RUN_MS)

  // What one tool event costs the helper's side, by command and by http: the processor time of the processes started for it and of the
  // holder. Linux only, where both are read from /proc. The CLI's own cost (starting a process, or sending a request) is not in either.
  it.skipIf(process.platform !== 'linux')('a posted tool event costs the helper less processor time than a started hook command', async () => {
    const N = 400
    const f = folders()
    let s: Started | null = null
    let at: { port: number; token: string } | null = null
    /** Clock ticks of a process: its own, and those of the children it has waited for. */
    const ticks = (pid: number): { own: number; children: number } => {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8')
      const v = stat.slice(stat.lastIndexOf(')') + 2).split(' ').map(Number)
      return { own: v[11] + v[12], children: v[13] + v[14] }
    }
    const hz = Number(noted('getconf CLK_TCK', () => spawnSync('getconf', ['CLK_TCK'], { encoding: 'utf8' })).stdout) || 100
    const body = JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 'hk', tool_name: 'Read', tool_use_id: 'toolu_hk_cost', tool_input: { file_path: 'x'.repeat(6000) } })
    try {
      let command: { command: string; args: string[] } | null = null
      s = await hold(f, [FAKE], cliEnv(f, await deadPort()), (p) => { at = p }, (sid, store) => {
        const hooks = helperHooksBlockFor({ helperPath: HELPER, store, sid, launcher: 'sh' }, ['PreToolUse'], version) as { PreToolUse: Array<{ hooks: Array<{ command: string; args: string[] }> }> }
        command = hooks.PreToolUse[0].hooks[0]
      })
      const holder = s.holder.pid as number
      const run = command as unknown as { command: string; args: string[] }
      const before = { self: ticks(process.pid), holder: ticks(holder) }
      let t0 = Date.now()
      for (let i = 0; i < N; i++) expect(noted(`hook command ${i + 1} of ${N}`, () => spawnSync(run.command, run.args, { input: body, timeout: 10_000 })).status).toBe(0)
      const commandWall = (Date.now() - t0) / N
      const between = { self: ticks(process.pid), holder: ticks(holder) }
      const to = at as unknown as { port: number; token: string }
      t0 = Date.now()
      for (let i = 0; i < N; i++) expect(await postEvent(to, body)).toBe(200)
      const httpWall = (Date.now() - t0) / N
      const after = { holder: ticks(holder) }
      const commandMs = ((between.self.children - before.self.children + between.holder.own - before.holder.own) * 1000) / hz / N
      const httpMs = ((after.holder.own - between.holder.own) * 1000) / hz / N
      say(`${process.platform} one tool event of ${body.length} bytes, ${N} each way: by command 1 process started, ${commandMs.toFixed(2)} ms of processor (the process and the holder), ${commandWall.toFixed(1)} ms of wall time; by http 0 processes, ${httpMs.toFixed(2)} ms of processor (the holder), ${httpWall.toFixed(1)} ms of wall time`)
      expect(httpMs).toBeLessThan(commandMs)
    } finally {
      s?.conn.close()
      if (s && s.holder.exitCode === null && s.holder.signalCode === null) await endSpawned(s.holder, 5_000)
      drop(f.root)
    }
  }, 3 * RUN_MS)
})
