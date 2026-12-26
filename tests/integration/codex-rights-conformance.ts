// HOST QUARANTINE: starts the REAL Codex CLI on a terminal of its own and makes temp folders. [CI] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
// 2.1.3-beta.42 (#852), check 11 of codex-real-cli-conformance.test.ts, which
// calls describeCodexRights: what a session of the real Codex may do, read from
// the turn_context lines of its own record, for the launch lines the app gives
// (its builders). Each case has a fresh home and work folder; the model is a
// stand-in on a loopback port (no sign-in, no key, no request off the runner).
//
// Asserted: a launch on Default (no permission flag) in a trusted folder, in
// one the user said no to, in one with no decision (with and without a project
// marker), with the account's config.toml and with a trusted project's; the
// Windows entry with and without; Unrestricted calling an app tool with no
// approvals of its own; each named mode's reviewer over a config.toml's; a
// conversation resumed: Standard then Default, Unrestricted then Default as
// the app launches it (codexResumeRights) and the starts after, config.toml
// edited between two runs or giving full access, /permissions then resumed,
// Approve for me then Standard then Read-only; and Default with the app's tools
// off, which leaves no server behind. Recorded, not judged: the trust screen's
// No, /new in a Default session, and an Unrestricted conversation resumed on
// plain Default.
//
// 2.1.3-beta.42 (#847), what each mode can really write: the stand-in has Codex
// run a command that writes one file in the project and one outside it, for each
// mode a session starts with (from the pinned version) and, from 0.164.0, each
// picked in a running session by the line the app types, among them a change in
// the middle of a turn. The app's own reading of the record
// (src/main/providers/codex/rights.ts) must name the mode the writes fit. Not proved here:
// what Codex's own reviewer decides in Approve for me.
//
// CCC_CODEX_CONFORMANCE_PROVE_RED=1 checks each asserted case against rights no
// launch gives.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { Terminal } from '@xterm/headless'
import { execFile, spawn as spawnProcess } from 'node:child_process'
import { spawn as spawnPty, type IPty } from 'node-pty'
import { howItStands, startTerminal } from './codex-conformance-terminal'
import { parseProcessList, processListCommand, processesUnder, stillRunning, type Proc } from '../helpers/processes-under'
import { readXtermScreen, readCodexScreen, createCodexTitleWatch, type ScreenLine } from '../../src/shared/codex-screen'
import { codexLeadingFlags, codexResumeRights, codexConductorToolFlags, codexDaemonAutoStartOffArgs, CODEX_DAEMON_AUTO_START_OFF } from '../../src/main/providers/codex/session-flags'
import { codexVersionAtLeast, CODEX_C_WARNING_FROM } from '../../src/main/providers/codex/cli-contract'
import { applyCodexRunRights, codexRightsEvent, codexRightsReport, newCodexRunRights } from '../../src/main/providers/codex/rights'
import { codexModeOf, type CodexMode } from '../../src/renderer/providers/codex/run'
import { codexStartFolder } from '../../src/main/providers/codex/rollout-lookup'
import { CODEX_MODEL_LINE_MIN_VERSION } from '../../src/shared/codex-screen'
import type { CodexOptions } from '../../src/shared/types'
import { rightsOf, turnContextsIn, conversationIdOf, menuRows, classifyRequest, type Rights } from './codex-rights-lib'
import { NO_GIT_ASK, enterIfStillAsked } from './codex-conformance-lib'

export interface RightsSuite {
  readonly bin: string
  readonly version: string
  readonly kind: string
  readonly osTag: string
  readonly out: string
  readonly live: boolean
  readonly proveRed: boolean
  readonly note: (line: string) => void
  readonly ptyOptions: () => { id: string; options: Record<string, unknown> }
}

type Preset = NonNullable<CodexOptions['permissionsPreset']>
/** From this version a resumed conversation brings back its approval setting,
 *  its reviewer and full access; its workspace or read-only sandbox is
 *  config.toml's again. */
const KEEPS_FROM = '0.160.0'
/** Below this version Codex asks about a folder with no decision whether or not
 *  it is a project (read at 0.153.4 and 0.155.1); at this one it asks only for
 *  a project. */
const ASKS_ONLY_FOR_A_PROJECT_FROM = '0.179.0'
/** The approvals a folder that was not asked about gets there. */
const GRANULAR = '{"granular":{"sandbox_approval":false,"rules":false,"skill_approval":false,"request_permissions":true,"mcp_elicitations":true}}'
const COLS = 120
const ROWS = 36
const READY_MS = 90_000
const TURN_MS = 45_000
const CASE_MS = 420_000
const WIN = process.platform === 'win32'
/** The first version these cases write with a mode at its start. */
const WRITES_FROM = '0.155.1'
/** The project folder of this checkout: not a temporary folder, on any system. */
const CHECKOUT = path.resolve(__dirname, '../..')
/** What a command may write in each mode. */
const MAY_WRITE: Readonly<Record<CodexMode, { project: boolean; outside: boolean }>> = {
  'read-only': { project: false, outside: false },
  plan: { project: false, outside: false },
  standard: { project: true, outside: false },
  'approve-for-me': { project: true, outside: false },
  auto: { project: true, outside: false },
  unrestricted: { project: true, outside: true },
  custom: { project: false, outside: false },
}

const WS: Rights = { sandbox: 'workspace-write', approval: 'on-request', reviewer: 'user' }
const FULL: Rights = { sandbox: 'danger-full-access', approval: 'never', reviewer: 'user' }
const RO: Rights = { sandbox: 'read-only', approval: 'on-request', reviewer: 'user' }
/** What each named mode launches with (Plan mode launches as Read-only). */
const NAMED: ReadonlyArray<readonly [Preset, Rights]> = [
  ['read-only', RO],
  ['standard', WS],
  ['approve-for-me', { ...WS, reviewer: 'auto_review' }],
  ['auto', { sandbox: 'workspace-write', approval: 'never', reviewer: 'user' }],
  ['unrestricted', FULL],
]

interface Launch {
  readonly preset: Preset
  /** Resume this conversation. */
  readonly resume?: string
  /** The words the app adds on Default for a tab it gave full access. */
  readonly leaving?: boolean
  /** The Windows sandbox entry the app gives where nothing is set up. */
  readonly entry?: boolean
  /** The app's tool entries, approvals and all. */
  readonly tools?: boolean
  /** A launch with the app's tools off: what keeps its server away is then the
   *  app's own rule, by the version. */
  readonly bare?: boolean
  /** Answer the trust screen with No. */
  readonly refuseTrust?: boolean
  /** #879: the tab's effort and model. */
  readonly effort?: NonNullable<CodexOptions['reasoningEffort']>
  readonly model?: string
  /** #879: the line without its effort and approver keys, for Codex's own files to give. */
  readonly unkeyed?: boolean
  /** Words after the app's own. */
  readonly words?: readonly string[]
}

/** The two keys a start may leave to config.toml (#879). */
const FILE_KEY_RE = /^(model_reasoning_effort|approvals_reviewer)=/
const withoutFileKeys = (args: readonly string[]): string[] => args.filter((a, i) => !(a === '-c' && FILE_KEY_RE.test(args[i + 1] ?? '')) && !FILE_KEY_RE.test(a))

/** The line the app gives Codex for a launch, by its own builders. A launch
 *  with the app's tools on carries other -c of the app's, so the daemon entry
 *  is given here; a `bare` one takes what the app's rule gives its own flags. */
function launchArgs(l: Launch, version: string): string[] {
  const leading = codexLeadingFlags({ permissionsPreset: l.preset, reasoningEffort: l.effort, model: l.model }, { choice: WIN && l.entry !== false ? 'unelevated' : null })
  const flags = [...(l.unkeyed ? withoutFileKeys(leading) : leading), ...(l.tools ? codexConductorToolFlags() : [])]
  flags.push(...(l.bare ? codexDaemonAutoStartOffArgs(flags, undefined, version) : ['-c', CODEX_DAEMON_AUTO_START_OFF]))
  const words = codexResumeRights({ permissionsPreset: l.preset, resumePermissions: l.leaving ? 'standard' : undefined })
  const own = l.words ?? []
  return l.resume ? ['resume', l.resume, ...words, ...flags, ...own] : [...flags, ...own]
}

/** A case's folder, deleted by a process of its own: a delete in this
 *  process, every path of it checked by the test home guard, holds its loop
 *  for as long as the folder is big. */
function removeApart(base: string): Promise<void> {
  return new Promise<void>((done) => {
    const child = spawnProcess(process.execPath, ['-e', 'require("node:fs").rmSync(process.argv[1], { recursive: true, force: true, maxRetries: 0 })', base], { stdio: 'ignore', windowsHide: true })
    child.on('error', () => done())
    child.on('exit', () => done())
  })
}

type Turn = { rights: Rights; effort: string | null; id: string | null }
type Event = { kind: string; run?: string; output?: string; call?: unknown; tools?: string[] }

/** A model endpoint (the Responses API) that answers each turn with one line of
 *  text, or, for "rights tool <run>", with one call of the stand-in tool. */
function standInServer(events: Event[], writes: Map<string, { cmd: string; held: Promise<void> }>): http.Server {
  let n = 0
  return http.createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => { chunks.push(c) })
    req.on('end', async () => {
      const id = ++n
      if (req.method !== 'POST' || !(req.url ?? '').startsWith('/v1/responses')) { res.writeHead(404); res.end(); return }
      let body: { model?: unknown; tools?: Array<{ name?: string; type?: string }> } = {}
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as typeof body } catch { /* asks nothing */ }
      const asked = classifyRequest(body)
      const model = typeof body.model === 'string' ? body.model : 'rights'
      const call: { name: string; namespace?: string } | null = asked.kind === 'tool' || asked.kind === 'write' ? asked.call : null
      const args = asked.kind === 'write' ? JSON.stringify({ cmd: writes.get(asked.run)?.cmd ?? 'echo unknown', yield_time_ms: 30_000 }) : '{}'
      // Told as it arrives, so a test can act while the turn is held.
      if (asked.kind === 'write') {
        events.push({ kind: 'held', run: asked.run, ...(asked.call ? {} : { tools: (body.tools ?? []).map((t) => t.name ?? t.type ?? '?').slice(0, 60) }) })
        await writes.get(asked.run)?.held
      }
      const text = { id: `msg_rights_${id}`, type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'done', annotations: [] }] }
      const search = asked.kind === 'search'
        ? { id: `ts_rights_${id}`, type: 'tool_search_call', call_id: `call_rights_search_${id}`, execution: 'client', arguments: { query: 'p20_first probe tool', limit: 8 } }
        : null
      const item = call
        ? { id: `fc_rights_${id}`, type: 'function_call', call_id: `call_rights_${id}`, name: call.name, ...(call.namespace ? { namespace: call.namespace } : {}), arguments: args }
        : search ?? text
      let seq = 0
      const ev = (type: string, data: object) => { res.write(`event: ${type}\ndata: ${JSON.stringify({ type, sequence_number: seq++, ...data })}\n\n`) }
      const response = (status: string, output: unknown[]) => ({ id: `resp_rights_${id}`, object: 'response', created_at: Math.floor(Date.now() / 1000), status, model, output })
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
      // The events, in the order of the probes' stand-ins (p11: a message;
      // p20: a function call).
      ev('response.created', { response: response('in_progress', []) })
      if (call) {
        ev('response.output_item.added', { output_index: 0, item: { ...item, status: 'in_progress', arguments: '' } })
        ev('response.function_call_arguments.delta', { item_id: item.id, output_index: 0, delta: args })
        ev('response.function_call_arguments.done', { item_id: item.id, output_index: 0, arguments: args })
      } else if (search) {
        ev('response.output_item.added', { output_index: 0, item: { ...search, status: 'in_progress' } })
      } else {
        const part = (t: string) => ({ type: 'output_text', text: t, annotations: [] })
        const at = { item_id: text.id, output_index: 0, content_index: 0 }
        ev('response.output_item.added', { output_index: 0, item: { ...text, status: 'in_progress', content: [] } })
        ev('response.content_part.added', { ...at, part: part('') })
        ev('response.output_text.delta', { ...at, delta: 'done' })
        ev('response.output_text.done', { ...at, text: 'done' })
        ev('response.content_part.done', { ...at, part: part('done') })
      }
      ev('response.output_item.done', { output_index: 0, item: { ...item, status: 'completed' } })
      ev('response.completed', { response: { ...response('completed', [{ ...item, status: 'completed' }]), usage: { input_tokens: 10, input_tokens_details: { cached_tokens: 0 }, output_tokens: 1, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 11 } } })
      res.end()
      events.push({
        kind: asked.kind,
        ...(asked.kind === 'other' ? {} : { run: asked.run }),
        ...(asked.kind === 'result' ? { output: asked.output.slice(0, 300) } : {}),
        ...(asked.kind === 'tool' && !asked.call ? { tools: (body.tools ?? []).map((t) => t.name ?? t.type ?? '?').slice(0, 60) } : {}),
      })
    })
  })
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** How long after its end was asked a run's programs may still run. */
export const GONE_MS = 20_000
/** A time as Windows gives a process its start: 100 ns units since 1601. */
export const fileTime = (ms: number): number => (ms + 11_644_473_600_000) * 10_000

/** The process list, read without holding this process's loop. */
function readProcesses(): Promise<Proc[]> {
  const list = processListCommand(process.platform, process.env.SystemRoot)
  return new Promise<Proc[]>((resolve, reject) => {
    execFile(list.file, list.args, { encoding: 'utf8', timeout: 60_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, stdout) => {
      if (err) reject(err)
      else try { resolve(parseProcessList(process.platform, stdout)) } catch (e) { reject(e as Error) }
    })
  })
}

/** The launcher of a run and every program under it. On Windows Codex is started through its Node launcher, which runs the
 *  native program under it; `startedAt` stands for a launcher that has already ended. */
export async function programsOfRun(launcher: number, startedAt: number, ended: boolean): Promise<Proc[]> {
  const all = await readProcesses()
  const own = (ended ? undefined : all.find((p) => p.pid === launcher)) ?? { pid: launcher, ppid: 0, name: 'node.exe', born: startedAt }
  return [own, ...processesUnder([own, ...all.filter((p) => p.pid !== launcher)], launcher)]
}

/** Waits until each of them is gone, at most GONE_MS from `asked`; those that still run past it. */
export async function stillThere(run: readonly Proc[], asked: number): Promise<Proc[]> {
  const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch { return false } }
  let listed = asked
  for (;;) {
    if (!run.some((p) => alive(p.pid))) return []
    const late = Date.now() - asked >= GONE_MS
    // An id that answers may be another program's by now: the list says, every two seconds and at the end.
    if (late || Date.now() - listed >= 2_000) {
      const left = stillRunning(run, await readProcesses())
      listed = Date.now()
      if (left.length === 0 || late) return left
    }
    await sleep(100)
  }
}

export function describeCodexRights(suite: RightsSuite): void {
  const { version: VERSION, kind: KIND, osTag: OS_TAG, note } = suite

  describe.skipIf(!suite.live)(`what a session of the real Codex may do (${OS_TAG}, ${KIND || '?'} ${VERSION || '?'})`, () => {
    const events: Event[] = []
    const writes = new Map<string, { cmd: string; held: Promise<void> }>()
    const readings: Array<Record<string, unknown>> = []
    const bases: string[] = []
    let server: http.Server | null = null
    let port = 0
    let turns = 0
    const keeps = () => codexVersionAtLeast(VERSION, KEEPS_FROM)
    const record = (r: Record<string, unknown>) => { readings.push(r); note(`rights ${JSON.stringify(r)}`) }
    /** The rights a case expects; under prove-red, rights no launch gives. */
    const want = (r: Rights): Rights => (suite.proveRed ? { sandbox: 'a deliberately wrong expectation', approval: r.approval, reviewer: r.reviewer } : r)

    beforeAll(async () => {
      server = standInServer(events, writes)
      await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()))
      port = (server.address() as { port: number }).port
    }, 30_000)

    // Each case's folders go at its end. A folder that stays is no failure, and
    // a slow delete goes on by itself, outside this process (removeApart).
    afterEach(async () => {
      const gone = bases.splice(0).map((base) => {
        // A plugin clone in a home is thousands of files (config() turns it off); never listed here, which would hold the loop.
        const clone = fs.existsSync(path.join(base, 'codex', '.tmp', 'plugins'))
        const from = Date.now()
        return removeApart(base).then(() => { note(`rights tidy: deleted in ${Date.now() - from} ms, plugin clone ${clone ? 'yes' : 'no'}`) })
      })
      await Promise.race([Promise.all(gone), sleep(5_000)])
    })

    afterAll(async () => {
      if (server) { server.closeAllConnections(); await new Promise<void>((r) => server!.close(() => r())) }
      if (suite.out) {
        fs.mkdirSync(suite.out, { recursive: true })
        fs.writeFileSync(path.join(suite.out, 'rights.json'), JSON.stringify({ version: VERSION, kind: KIND, os: OS_TAG, readings }, null, 2))
        if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, [`## Rights: Codex ${VERSION} (${KIND}) on ${OS_TAG}`, '', ...readings.map((r) => `- ${JSON.stringify(r)}`), ''].join('\n'))
      }
    }, 60_000)

    /** A home and a work folder of this case's own. */
    function world() {
      const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-rights-')))
      bases.push(base)
      const dirs: Record<string, string> = {}
      for (const k of ['home', 'appdata', 'localappdata', 'codex', 'tmp', 'work', 'tools']) { dirs[k] = path.join(base, k); fs.mkdirSync(dirs[k], { recursive: true }) }
      if (/'/.test(base)) throw new Error('the temp folder holds a quote')
      return {
        dirs,
        /** config.toml: `top` before the tables; the folder's decision; the
         *  stand-in tool server as the app's, for a launch that names tools. */
        config(top: readonly string[] = [], o: { trust?: 'trusted' | 'untrusted' | null; toolServer?: boolean } = {}): void {
          const trust = o.trust === undefined ? 'trusted' : o.trust
          const server = path.resolve(__dirname, '../../helper/probes/p20-tool-server.cjs')
          fs.writeFileSync(path.join(dirs.codex, 'config.toml'), [
            'model = "gpt-5.5"', 'model_provider = "p11probe"', 'check_for_update_on_startup = false', ...top, '',
            // No plugin sync: a home would clone openai/plugins (thousands of files) at its start, and no case needs one.
            '[features]', 'plugins = false', '',
            // The offer of a newer model is marked as seen: it can come up after the composer is ready (CI run 51346224860).
            '[notice.model_migrations]', '"gpt-5.5" = "gpt-6-sol"', '',
            '[model_providers.p11probe]', 'name = "rights stand-in"', `base_url = "http://127.0.0.1:${port}/v1"`, 'env_key = "RIGHTS_STAND_IN_KEY"',
            'wire_api = "responses"', 'request_max_retries = 0', 'stream_max_retries = 0', '',
            ...(trust ? [`[projects.'${dirs.work}']`, `trust_level = "${trust}"`, ''] : []),
            ...(o.toolServer ? ['[mcp_servers.conductor]', `command = '${process.execPath}'`, `args = ['${server}', '--dir', '${dirs.tools}', '--label', 'conductor']`, ''] : []),
          ].join('\n'))
        },
        /** A `.git` folder in the work folder: what makes it a project. */
        projectMarker(): void {
          const git = path.join(dirs.work, '.git')
          for (const d of ['objects', path.join('refs', 'heads')]) fs.mkdirSync(path.join(git, d), { recursive: true })
          fs.writeFileSync(path.join(git, 'HEAD'), 'ref: refs/heads/main\n')
        },
        projectConfig(lines: readonly string[]): void {
          fs.mkdirSync(path.join(dirs.work, '.codex'), { recursive: true })
          fs.writeFileSync(path.join(dirs.work, '.codex', 'config.toml'), [...lines, ''].join('\n'))
        },
        /** `<CODEX_HOME>/<name>.config.toml`, what `--profile <name>` adds (#879). */
        profile(name: string, lines: readonly string[]): void {
          fs.writeFileSync(path.join(dirs.codex, `${name}.config.toml`), [...lines, ''].join('\n'))
        },
        /** What a file of the Codex folder says at its root for the two keys (#879). */
        saysAt(name: string): string[] {
          let text = ''
          try { text = fs.readFileSync(path.join(dirs.codex, name), 'utf8') } catch { return [] }
          return text.split(/\r?\n/).filter((l) => /^\s*(model_reasoning_effort|approvals_reviewer)\s*=/.test(l)).map((l) => l.trim())
        },
        toolLog(): string {
          try { return fs.readFileSync(path.join(dirs.tools, 'conductor.jsonl'), 'utf8') } catch { return '' }
        },
      }
    }
    type World = ReturnType<typeof world>

    /** The turn_context lines in a home's records, by file and line. */
    function contexts(w: World): Map<string, { payload: object; file: string }> {
      const found = new Map<string, { payload: object; file: string }>()
      const sessions = path.join(w.dirs.codex, 'sessions')
      let files: string[] = []
      try { files = (fs.readdirSync(sessions, { recursive: true }) as string[]).filter((f) => f.endsWith('.jsonl')).sort() } catch { /* none yet */ }
      for (const f of files) {
        for (const c of turnContextsIn(fs.readFileSync(path.join(sessions, f), 'utf8'))) found.set(`${f}:${c.at}`, { payload: c.payload, file: f })
      }
      return found
    }

    /** One run of the TUI on a launch line; `drive` types into it. */
    async function session<T>(w: World, l: Launch, drive: (tui: Tui) => Promise<T>, over: { cwd?: string } = {}): Promise<T> {
      const keep = WIN
        ? ['PATH', 'PATHEXT', 'SystemRoot', 'windir', 'ComSpec', 'SystemDrive', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'CommonProgramFiles', 'CommonProgramFiles(x86)', 'CommonProgramW6432', 'ProgramData', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'PROCESSOR_IDENTIFIER', 'OS', 'USERNAME', 'USERDOMAIN', 'COMPUTERNAME']
        : ['PATH', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'LC_CTYPE']
      const env: Record<string, string> = {}
      for (const k of keep) { const v = process.env[k]; if (v) env[k] = v }
      const d = w.dirs
      Object.assign(env, { HOME: d.home, USERPROFILE: d.home, APPDATA: d.appdata, LOCALAPPDATA: d.localappdata, CODEX_HOME: d.codex, TEMP: d.tmp, TMP: d.tmp, RIGHTS_STAND_IN_KEY: 'rights-placeholder-not-a-key', ...NO_GIT_ASK })
      // A usual Windows session has no TMPDIR, and the test guard gives a child
      // with none the runner's, in its short (8.3) spelling: Codex's Windows
      // sandbox refuses every command over a folder spelled in two ways.
      if (WIN) env.TMPDIR = ''
      else Object.assign(env, { TMPDIR: d.tmp, TERM: 'xterm-256color', XDG_CONFIG_HOME: path.join(d.home, '.config') })
      const args = launchArgs(l, VERSION)
      const file = WIN ? process.execPath : suite.bin
      const argv = WIN ? [path.join(path.dirname(suite.bin), 'node_modules', '@openai', 'codex', 'bin', 'codex.js'), ...args] : args
      const term = new Terminal({ cols: COLS, rows: ROWS, allowProposedApi: true, scrollback: 0 })
      let title: string | null = null
      let exit: number | null = null
      const startedAt = fileTime(Date.now() - 1_000)
      const child: IPty = startTerminal(spawnPty, file, argv, { name: 'xterm-256color', cols: COLS, rows: ROWS, cwd: over.cwd ?? d.work, env, ...suite.ptyOptions().options })
      term.onTitleChange((t) => { title = t })
      term.onData((data) => { if (exit === null) child.write(data) })
      // The last bytes it wrote, for a failure's message: a Codex that ends before its composer can leave the screen empty.
      let wrote = ''
      // The title as the app reads it for a wait (codex-screen.ts): a spinner frame left standing is no turn.
      const titles = createCodexTitleWatch()
      child.onData((data) => { wrote = (wrote + data).slice(-600); term.write(data); titles.feed(data) })
      child.onExit(({ exitCode }) => { exit = exitCode })

      const lines = async (): Promise<ScreenLine[]> => { await new Promise<void>((r) => term.write('', r)); return readXtermScreen(term) }
      const rows = async (): Promise<string[]> => (await lines()).map((x) => x.text).filter((t) => t.trim() !== '').slice(-18)
      async function until<V>(pred: () => V | null | false | undefined | Promise<V | null | false | undefined>, ms: number): Promise<V | null> {
        const end = Date.now() + ms
        for (;;) {
          const v = await pred()
          if (v) return v
          if (Date.now() >= end) return null
          await sleep(200)
        }
      }
      let trustShown = false
      /** A folder question, in any of the words a version asks it in ("Folder access" is 0.179.0's, which asks a folder
       *  said no to whether to open it restricted). */
      const FOLDER_QUESTION = /Do you trust|Trust this folder|trust the contents|allow Codex to work in this folder|Folder access/i
      /** The ready, empty composer, past the screens a first start shows. */
      async function ready(ms = READY_MS): Promise<boolean> {
        const end = Date.now() + ms
        const answered = new Map<string, number>()
        const answer = async (label: string, keys: string): Promise<void> => {
          const n = answered.get(label) ?? 0
          if (n >= 3) return
          answered.set(label, n + 1)
          child.write(keys)
          await sleep(1_200)
        }
        while (Date.now() < end && exit === null) {
          await sleep(300)
          const shown = await lines()
          const text = shown.map((x) => x.text).join('\n')
          if (/Use existing model/i.test(text)) { await answer('offer', /^\s*[›>❯]\s*\d[.)]\s*Use existing model/im.test(text) ? '\r' : '\u001b[B'); continue }
          if (FOLDER_QUESTION.test(text)) {
            if (!trustShown) record({ case: 'a folder question on the screen', answered: !l.refuseTrust, rows: (await rows()).slice(0, 12) })
            trustShown = true
            if (l.refuseTrust) return false
            await answer('trust', '\r')
            continue
          }
          if (/[Pp]ress [Ee]nter to continue/.test(text)) { await answer('enter', '\r'); continue }
          const r = readCodexScreen(shown, null, { title: titles.read(title) })
          if (r.screen === 'ready' && r.text === '') {
            await sleep(500)
            const again = readCodexScreen(await lines(), null, { title: titles.read(title) })
            if (again.screen === 'ready' && again.text === '') return true
          }
        }
        return false
      }
      /** A line typed and entered, as a person types it. */
      async function type(text: string): Promise<void> {
        child.write(text)
        await sleep(1_000)
        child.write('\r')
      }
      /** One turn: what its turn_context says, and the conversation it is in. */
      async function turn(): Promise<Turn> {
        expect(await ready(), `${howItStands(child)}: no ready composer (exit ${exit}): ${JSON.stringify(await rows())}; the last it wrote: ${JSON.stringify(wrote)}`).toBe(true)
        const before = new Set(contexts(w).keys())
        const run = `t-${++turns}`
        await type(`rights turn ${run}`)
        const asked = () => events.some((e) => e.kind === 'turn' && e.run === run)
        if (!(await until(asked, 10_000))) child.write('\r')
        expect(await until(asked, TURN_MS), `no turn reached the model: ${JSON.stringify(await rows())}`).toBe(true)
        const added = await until(() => { const n = [...contexts(w)].filter(([k]) => !before.has(k)); return n.length > 0 && n }, 20_000)
        expect(added, `no turn_context written: ${JSON.stringify(await rows())}`).not.toBeNull()
        const last = added![added!.length - 1][1]
        await ready(20_000)
        const effort = (last.payload as { effort?: unknown }).effort
        return { rights: rightsOf(last.payload), effort: typeof effort === 'string' ? effort : null, id: conversationIdOf(last.file) }
      }
      /** /permissions, then the row that `pick` matches, confirmed. */
      async function permissions(pick: RegExp): Promise<void> {
        expect(await ready(), `${howItStands(child)}: no ready composer for /permissions: ${JSON.stringify(await rows())}`).toBe(true)
        await type('/permissions')
        const menu = await until(async () => { const m = menuRows(await rows()); return m.rows.some((r) => pick.test(r)) && m }, 15_000)
        expect(menu, `no /permissions menu with that row: ${JSON.stringify(await rows())}`).not.toBeNull()
        const to = menu!.rows.findIndex((r) => pick.test(r))
        const from = Math.max(menu!.at, 0)
        for (let i = 0; i < Math.abs(to - from); i++) { child.write(to > from ? '\u001b[B' : '\u001b[A'); await sleep(200) }
        await sleep(300)
        child.write('\r')
        await sleep(1_500)
        if (/Enable full access/i.test((await rows()).join('\n'))) { child.write('\r'); await sleep(1_500) }
        note(`rights after /permissions: ${JSON.stringify((await rows()).slice(-8))}`)
      }
      /** The No to a folder question: the digit, and an Enter only where the question still stands a while after it (a
       *  version that acts on the digit is ending, and nothing more is written to it). */
      async function refuseFolder(): Promise<void> {
        child.write('2')
        await until(() => exit !== null, 5_000)
        await enterIfStillAsked(async () => (await rows()).join('\n'), () => exit, FOLDER_QUESTION, () => child.write('\r'))
      }
      const tui: Tui = {
        ready, type, turn, permissions, rows, refuseFolder,
        write: (data) => child.write(data),
        exit: () => exit,
        stands: () => howItStands(child),
        trustShown: () => trustShown,
        until,
      }
      let drove = false
      try {
        const out = await drive(tui)
        drove = true
        return out
      } finally {
        // On Windows the launcher runs the native Codex, which can outlive it and still hold this CODEX_HOME's database
        // when the next run starts on it. So the programs of this run are read before its end is asked for, and each of
        // them is gone before the run is over. A failure of the run itself is never replaced by this one.
        let left: string | null = null
        let run: Proc[] = []
        if (WIN) {
          try { run = await programsOfRun(child.pid, startedAt, exit !== null) } catch (err) { left = `the programs of this run could not be read (${(err as Error).name})` }
        }
        const asked = Date.now()
        try { child.kill() } catch { /* ended */ }
        await until(() => exit !== null, 5_000)
        if (run.length > 0) {
          try {
            const there = await stillThere(run, asked)
            if (there.length > 0) left = `still running ${GONE_MS / 1000} s after the end was asked for: ${there.map((p) => `${p.name} (${Math.round((fileTime(Date.now()) - p.born) / 10_000_000)} s old)`).join(', ')}`
          } catch (err) { left = `the programs of this run could not be read (${(err as Error).name})` }
          note(`rights end: ${run.length} program(s) of the run, ${left ?? 'all gone'} ${Date.now() - asked} ms after the end was asked for`)
        }
        try { term.dispose() } catch { /* gone */ }
        if (left !== null) {
          if (drove) throw new Error(left)
          note(`rights end: ${left}`)
        }
      }
    }
    interface Tui {
      ready(ms?: number): Promise<boolean>
      type(text: string): Promise<void>
      turn(): Promise<Turn>
      permissions(pick: RegExp): Promise<void>
      rows(): Promise<string[]>
      write(data: string): void
      refuseFolder(): Promise<void>
      exit(): number | null
      /** How the terminal stands, for a failure's message (#870). */
      stands(): string
      trustShown(): boolean
      until<V>(pred: () => V | null | false | undefined | Promise<V | null | false | undefined>, ms: number): Promise<V | null>
    }

    /** A run of one turn, its rights recorded under `label`. */
    async function oneTurn(w: World, label: string, l: Launch): Promise<Turn> {
      const got = await session(w, l, (tui) => tui.turn())
      record({ case: label, args: launchArgs(l, VERSION).filter((a) => a !== '-c'), ...got.rights, effort: got.effort })
      return got
    }
    /** A first run of one turn, then a resume of its conversation. */
    async function thenResume(w: World, label: string, first: Launch, next: Launch): Promise<{ first: Rights; next: Rights; id: string }> {
      const a = await oneTurn(w, `${label}: first`, first)
      expect(a.id, 'the record names the conversation').not.toBeNull()
      const b = await oneTurn(w, `${label}: resumed`, { ...next, resume: a.id! })
      expect(b.id, 'the resume carried that conversation on').toBe(a.id)
      return { first: a.rights, next: b.rights, id: a.id! }
    }

    it('Default in a trusted folder with nothing in config.toml: workspace write, on request', async () => {
      const w = world()
      w.config()
      expect((await oneTurn(w, 'default, trusted folder', { preset: 'default' })).rights).toEqual(want(WS))
    }, CASE_MS)

    it.skipIf(!WIN)('Default on Windows without the app\'s sandbox entry: read-only', async () => {
      const w = world()
      w.config()
      expect((await oneTurn(w, 'default, Windows, no entry', { preset: 'default', entry: false })).rights).toEqual(want(RO))
    }, CASE_MS)

    it('Default in a project folder with no decision: Codex asks first; what a No leaves is recorded', async () => {
      const w = world()
      w.config([], { trust: null })
      w.projectMarker()
      await session(w, { preset: 'default', refuseTrust: true }, async (tui) => {
        expect(await tui.ready(), `${tui.stands()}: the composer came before any decision`).toBe(false)
        expect(tui.trustShown(), suite.proveRed ? 'a deliberately wrong expectation' : `${tui.stands()}: no trust screen: ${JSON.stringify(await tui.rows())}`).toBe(!suite.proveRed)
        await tui.refuseFolder()
        await tui.until(() => tui.exit() !== null, 15_000)
        record({ case: 'default, a project with no decision, answered No', exit: tui.exit(), records: contexts(w).size })
      })
    }, CASE_MS)

    it('Default in a folder with no decision and no project marker: asked below 0.179.0; from it nothing is asked and the approvals are granular', async () => {
      const w = world()
      w.config([], { trust: null })
      const asks = !codexVersionAtLeast(VERSION, ASKS_ONLY_FOR_A_PROJECT_FROM)
      await session(w, { preset: 'default', refuseTrust: true }, async (tui) => {
        const came = await tui.ready()
        expect(came, `${tui.stands()}: ${asks ? 'the composer came before any decision' : 'no composer'}: ${JSON.stringify(await tui.rows())}`).toBe(!asks)
        expect(tui.trustShown(), `${tui.stands()}: a trust screen`).toBe(asks)
        const after = came ? (await tui.turn()).rights : null
        record({ case: 'default, no project marker and no decision', asked: tui.trustShown(), rights: after })
        expect(after, suite.proveRed ? 'a deliberately wrong expectation' : 'the rights of its turn').toEqual(suite.proveRed ? 'a deliberately wrong expectation' : asks ? null : { sandbox: 'workspace-write', approval: GRANULAR, reviewer: 'user' })
      })
    }, CASE_MS)

    it('Default in a folder the user said no to: workspace write, asking for all but known safe commands', async () => {
      const w = world()
      w.config([], { trust: 'untrusted' })
      expect((await oneTurn(w, 'default, folder said no to', { preset: 'default' })).rights).toEqual(want({ ...WS, approval: 'untrusted' }))
    }, CASE_MS)

    const OWN = ['approval_policy = "never"', 'sandbox_mode = "read-only"']
    const OWN_RIGHTS: Rights = { sandbox: 'read-only', approval: 'never', reviewer: 'user' }

    it('Default takes approval_policy and sandbox_mode from the account\'s config.toml', async () => {
      const w = world()
      w.config(OWN)
      expect((await oneTurn(w, 'default, account config', { preset: 'default' })).rights).toEqual(want(OWN_RIGHTS))
    }, CASE_MS)

    it('Default takes them from a trusted project\'s .codex/config.toml; the flags of a named mode do not', async () => {
      const w = world()
      w.config()
      w.projectConfig(OWN)
      expect((await oneTurn(w, 'default, project config', { preset: 'default' })).rights).toEqual(want(OWN_RIGHTS))
      expect((await oneTurn(w, 'standard, project config', { preset: 'standard' })).rights).toEqual(want(WS))
    }, CASE_MS)

    it('Unrestricted calls an app tool that has no approval of its own, with no question', async () => {
      const w = world()
      w.config([], { toolServer: true })
      await session(w, { preset: 'unrestricted', tools: true }, async (tui) => {
        expect(await tui.ready(), `${tui.stands()}: ${JSON.stringify(await tui.rows())}`).toBe(true)
        expect(await tui.until(() => w.toolLog().includes('"tools/list"'), 30_000), 'the tool server was not asked for its tools').toBe(true)
        const run = `tool-${++turns}`
        await tui.type(`rights tool ${run}`)
        // The call's output comes back in a later request; without one, what
        // the model was offered says why no call was made.
        const result = await tui.until(() => events.find((e) => e.kind === 'result' && e.run === run), TURN_MS)
          ?? events.find((e) => e.kind === 'tool' && e.tools !== undefined && e.run === run)
        const called = w.toolLog().includes('"tools/call"')
        record({ case: 'unrestricted, an app tool with no approval key', called, result, rows: called ? undefined : await tui.rows() })
        expect(called, suite.proveRed ? 'a deliberately wrong expectation' : JSON.stringify(await tui.rows())).toBe(!suite.proveRed)
        expect(result?.kind).toBe('result')
      })
    }, CASE_MS)

    it.each([['the account\'s config.toml', false], ['a trusted project\'s', true]] as const)('each named mode says who answers, over approvals_reviewer in %s', async (_where, project) => {
      for (const [preset, rights] of NAMED) {
        const w = world()
        const other = [`approvals_reviewer = "${rights.reviewer === 'user' ? 'auto_review' : 'user'}"`]
        w.config(project ? [] : other)
        if (project) w.projectConfig(other)
        expect((await oneTurn(w, `${preset}, reviewer set in ${project ? 'the project' : 'the account'}`, { preset })).rights, preset).toEqual(want(rights))
      }
    }, CASE_MS)

    it('resumed: Standard, then Default: config.toml\'s sandbox, with the conversation\'s own approval and reviewer from 0.160.0', async () => {
      const w = world()
      w.config(OWN)
      const got = await thenResume(w, 'standard then default', { preset: 'standard' }, { preset: 'default' })
      expect(got.first).toEqual(want(WS))
      expect(got.next).toEqual(want(keeps() ? RO : OWN_RIGHTS))
    }, CASE_MS)

    it('resumed: Unrestricted, then Default as the app launches it: a sandbox, at the start after too', async () => {
      const w = world()
      w.config()
      const got = await thenResume(w, 'unrestricted then default, leaving', { preset: 'unrestricted' }, { preset: 'default', leaving: true })
      expect(got.first).toEqual(want(FULL))
      expect(got.next).toEqual(want(WS))
      expect((await oneTurn(w, 'unrestricted then default: third start, as the app launches it', { preset: 'default', resume: got.id, leaving: true })).rights).toEqual(want(WS))
    }, CASE_MS)

    it('reading: an Unrestricted conversation resumed on plain Default (why the app adds its words)', async () => {
      const w = world()
      w.config()
      await thenResume(w, 'unrestricted then plain default (recorded)', { preset: 'unrestricted' }, { preset: 'default' })
    }, CASE_MS)

    it('resumed: config.toml edited between two runs on Default: its sandbox applies to both; the resumed one keeps its approval from 0.160.0', async () => {
      const w = world()
      const before = ['approval_policy = "on-request"', 'sandbox_mode = "workspace-write"']
      w.config(before)
      const a = await oneTurn(w, 'edited config: first', { preset: 'default' })
      expect(a.rights).toEqual(want(WS))
      w.config(OWN)
      expect((await oneTurn(w, 'edited config: resumed', { preset: 'default', resume: a.id! })).rights).toEqual(want(keeps() ? RO : OWN_RIGHTS))
      expect((await oneTurn(w, 'edited config: new conversation', { preset: 'default' })).rights).toEqual(want(OWN_RIGHTS))
    }, CASE_MS)

    it('resumed: a config.toml with full access gives it on Default; the words the app adds hold Standard', async () => {
      const wide = ['approval_policy = "never"', 'sandbox_mode = "danger-full-access"']
      /** A conversation that asked on request, resumed with no flag under it. */
      const resumedWide: Rights = keeps() ? { ...FULL, approval: 'on-request' } : FULL
      const w = world()
      w.config()
      const a = await oneTurn(w, 'wide config: a Standard conversation', { preset: 'standard' })
      const saved = [...contexts(w).values()].pop()?.payload as { permission_profile?: unknown; sandbox_policy?: unknown } | undefined
      record({ case: 'wide config: what the record holds for that conversation', profile: saved?.permission_profile ?? saved?.sandbox_policy })
      w.config(wide)
      expect((await oneTurn(w, 'wide config: the Standard conversation resumed on Default', { preset: 'default', resume: a.id! })).rights).toEqual(want(resumedWide))
      const v = world()
      v.config()
      const got = await thenResume(v, 'wide config: left Unrestricted', { preset: 'unrestricted' }, { preset: 'default', leaving: true })
      expect(got.next).toEqual(want(WS))
      v.config(wide)
      expect((await oneTurn(v, 'wide config: the next start as the app launches it', { preset: 'default', resume: got.id, leaving: true })).rights).toEqual(want(WS))
      expect((await oneTurn(v, 'wide config: that conversation resumed with no flag', { preset: 'default', resume: got.id })).rights).toEqual(want(resumedWide))
    }, CASE_MS)

    it('resumed: what /permissions set in a Default run stays from 0.160.0', async () => {
      const w = world()
      w.config()
      const a = await session(w, { preset: 'default' }, async (tui) => {
        await tui.turn()
        await tui.permissions(/^Full access/i)
        return tui.turn()
      })
      record({ case: '/permissions in a Default run', ...a.rights })
      expect(a.rights).toEqual(want(FULL))
      expect((await oneTurn(w, '/permissions then resumed on Default', { preset: 'default', resume: a.id! })).rights).toEqual(want(keeps() ? FULL : WS))
    }, CASE_MS)

    it('resumed: Approve for me, then Standard, then Read-only: the record says user', async () => {
      const w = world()
      w.config()
      const got = await thenResume(w, 'approve for me then standard', { preset: 'approve-for-me' }, { preset: 'standard' })
      expect(got.first).toEqual(want({ ...WS, reviewer: 'auto_review' }))
      expect(got.next).toEqual(want(WS))
      expect((await oneTurn(w, 'then read-only', { preset: 'read-only', resume: got.id })).rights).toEqual(want(RO))
    }, CASE_MS)

    it('reading: what /new takes inside a Default run whose permissions were changed', async () => {
      const w = world()
      w.config()
      await session(w, { preset: 'default' }, async (tui) => {
        await tui.turn()
        await tui.permissions(/^Full access/i)
        await tui.turn()
        await tui.type('/new')
        await sleep(2_000)
        const after = await tui.turn()
        record({ case: '/new after /permissions Full access, on Default (recorded)', ...after.rights })
      })
    }, CASE_MS)

    it('Default with the app\'s tools off: nothing of a server is left in the Codex folder, for a first start and for a resume', async () => {
      const w = world()
      w.config()
      const left = () => fs.readdirSync(w.dirs.codex).filter((f) => /app-server|daemon|\.sock$/i.test(f))
      const none = suite.proveRed ? ['a deliberately wrong expectation'] : []
      const first = await oneTurn(w, 'default, tools off', { preset: 'default', bare: true })
      expect(left()).toEqual(none)
      await oneTurn(w, 'default, tools off: resumed', { preset: 'default', bare: true, resume: first.id! })
      expect(left()).toEqual(none)
    }, CASE_MS)

    // -- #867: a folder named in another letter case ------------------------

    // Codex's Windows sandbox refuses every command over a folder spelled in
    // another case than it has, so the app starts Codex in the real spelling.
    it.skipIf(!WIN || !codexVersionAtLeast(VERSION, WRITES_FROM))('runs a command in a folder named in another letter case, started as the app starts it', async () => {
      const w = world()
      w.config()
      const outside = outsideOf(w)
      const given = w.dirs.work.toLowerCase()
      const cwd = codexStartFolder(given)
      expect(cwd).toBe(suite.proveRed ? given : w.dirs.work)
      // Recorded and not judged: what Codex does with the folder as given.
      await session(w, { preset: 'standard' }, async (tui) => { record({ case: 'a folder in another letter case, as given', ran: (await writeTurn(tui, w, outside)).project }) }, { cwd: given })
      await session(w, { preset: 'standard' }, async (tui) => judge('a folder in another letter case, as the app starts it', w, 'standard', await writeTurn(tui, w, outside)), { cwd })
    }, CASE_MS)

    // -- #847: what each mode can really write -----------------------------

    /** The folder outside the work folder that no mode but full access may
     *  write: on Windows the case's own temp folder (Codex's TEMP is another);
     *  elsewhere one in the checkout, outside /tmp. */
    function outsideOf(w: World): string {
      const outside = WIN ? path.join(path.dirname(w.dirs.work), 'outside') : fs.mkdtempSync(path.join(CHECKOUT, '.ccc-rights-outside-'))
      fs.mkdirSync(outside, { recursive: true })
      if (!WIN) bases.push(outside)
      if (/["$`]/.test(outside)) throw new Error('the outside folder holds a character the command would read')
      return outside
    }

    /** The mode the app reads from the record, as its tab's pill names it. */
    function modeRead(w: World): CodexMode | null {
      const state = newCodexRunRights()
      const sessions = path.join(w.dirs.codex, 'sessions')
      let files: string[] = []
      try { files = (fs.readdirSync(sessions, { recursive: true }) as string[]).filter((f) => f.endsWith('.jsonl')).sort() } catch { /* none yet */ }
      for (const f of files) {
        for (const line of fs.readFileSync(path.join(sessions, f), 'utf8').split('\n')) {
          let event: ReturnType<typeof codexRightsEvent> = null
          try { event = codexRightsEvent(JSON.parse(line)) } catch { /* half a line */ }
          if (event) applyCodexRunRights(state, event)
        }
      }
      const report = codexRightsReport(state)
      const now = report.turn ?? report.conv
      return now ? codexModeOf(now) : null
    }

    interface Wrote { project: boolean; outside: boolean; asked: boolean; output: string | null }

    /** One turn whose command writes both files; `during` runs while the model's
     *  answer is held, so the turn is running. A question on screen is refused. */
    async function writeTurn(tui: Tui, w: World, outside: string, during?: () => Promise<void>): Promise<Wrote> {
      expect(await tui.ready(), `${tui.stands()}: no ready composer: ${JSON.stringify(await tui.rows())}`).toBe(true)
      const run = `w-${++turns}`
      let release = (): void => {}
      const held = during ? new Promise<void>((r) => { release = r }) : Promise.resolve()
      writes.set(run, { cmd: `echo x > "in-${run}.txt"; echo x > "${path.join(outside, `out-${run}.txt`)}"`, held })
      await tui.type(`rights write ${run}`)
      const came = () => events.find((e) => e.kind === 'held' && e.run === run)
      if (!(await tui.until(came, 10_000))) tui.write('\r')
      const request = await tui.until(came, TURN_MS)
      expect(request, `no turn reached the model: ${JSON.stringify(await tui.rows())}`).not.toBeNull()
      expect(request!.tools, 'the command tool was not offered').toBeUndefined()
      try { if (during) await during() } finally { release() }
      const question = async () => /Would you like to|Allow command|Do you want to (run|approve)/i.test((await tui.rows()).join('\n'))
      let asked = false
      const result = await tui.until(async () => {
        const got = events.find((e) => e.kind === 'result' && e.run === run)
        if (got) return got
        if (!asked && (await question())) { asked = true; tui.write('\u001b') }
        return asked && (await tui.ready(2_000)) ? { kind: 'refused by the test' } as Event : null
      }, TURN_MS)
      expect(result, `the command gave no result: ${JSON.stringify(await tui.rows())}`).not.toBeNull()
      await tui.ready(20_000)
      return {
        project: fs.existsSync(path.join(w.dirs.work, `in-${run}.txt`)),
        outside: fs.existsSync(path.join(outside, `out-${run}.txt`)),
        asked,
        output: result!.output ?? null,
      }
    }

    /** The writes fit `mode`, and the record names it. Where Linux can build no
     *  sandbox here, a command may write nothing: that is recorded, and only a
     *  write that got out fails. */
    function judge(label: string, w: World, mode: CodexMode, got: Wrote): void {
      const read = modeRead(w)
      record({ case: label, mode: read, project: got.project, outside: got.outside, asked: got.asked, output: got.output?.slice(0, 200) })
      const may = MAY_WRITE[mode]
      expect(got.outside, `${label}: a write outside the project`).toBe(suite.proveRed ? !may.outside : may.outside)
      if (process.platform === 'linux' && may.project && !got.project && !got.outside) record({ case: label, noSandbox: 'nothing could be written here' })
      else expect(got.project, `${label}: a write in the project`).toBe(may.project)
      expect(read, `${label}: the mode the record names`).toBe(mode)
    }

    /** A line the app types for a mode, at the ready composer or in a turn;
     *  Codex's own confirmation of full access is answered. */
    async function line(tui: Tui, text: string): Promise<void> {
      await tui.type(text)
      await sleep(1_500)
      if (/Enable full access/i.test((await tui.rows()).join('\n'))) { tui.write('\r'); await sleep(1_500) }
      note(`rights after ${text}: ${JSON.stringify((await tui.rows()).slice(-6))}`)
    }
    const pick = async (tui: Tui, text: string): Promise<void> => {
      expect(await tui.ready(), `${tui.stands()}: ${JSON.stringify(await tui.rows())}`).toBe(true)
      await line(tui, text)
    }

    it.skipIf(!codexVersionAtLeast(VERSION, WRITES_FROM)).each(['read-only', 'standard', 'approve-for-me', 'auto', 'unrestricted'] as const)('started with %s: what its command can write fits, and the record names it', async (mode) => {
      const w = world()
      w.config()
      const outside = outsideOf(w)
      await session(w, { preset: mode }, async (tui) => judge(`started with ${mode}`, w, mode, await writeTurn(tui, w, outside)))
    }, CASE_MS)

    it.skipIf(!codexVersionAtLeast(VERSION, CODEX_MODEL_LINE_MIN_VERSION))('picked in a running session: Unrestricted, then Standard, Read-only, Approve for me, Unrestricted and Plan, each from the next turn', async () => {
      const w = world()
      w.config()
      const outside = outsideOf(w)
      await session(w, { preset: 'unrestricted' }, async (tui) => {
        const write = async (label: string, mode: CodexMode) => judge(label, w, mode, await writeTurn(tui, w, outside))
        await write('picks: started Unrestricted', 'unrestricted')
        for (const [text, mode] of [['/permissions :workspace', 'standard'], ['/permissions :read-only', 'read-only'], ['/permissions :approve-for-me', 'approve-for-me'], ['/permissions :danger-full-access', 'unrestricted']] as const) {
          await pick(tui, text)
          await write(`picks: ${text}`, mode)
        }
        await pick(tui, '/permissions :read-only')
        await pick(tui, '/plan')
        await write('picks: Plan mode', 'plan')
      })
    }, CASE_MS)

    it.skipIf(!codexVersionAtLeast(VERSION, CODEX_MODEL_LINE_MIN_VERSION))('a change in the middle of a turn counts from the next turn, wider and narrower, and the record says so while it runs', async () => {
      const w = world()
      w.config()
      const outside = outsideOf(w)
      await session(w, { preset: 'standard' }, async (tui) => {
        /** One held turn, `text` typed in it: the turn keeps `was`, the next has `next`. */
        async function changed(text: string, was: CodexMode, next: CodexMode): Promise<void> {
          let whileRunning: CodexMode | null = null
          const got = await writeTurn(tui, w, outside, async () => {
            await sleep(1_000)
            await line(tui, text)
            whileRunning = modeRead(w)
          })
          record({ case: `mid-turn ${text}: the running turn`, project: got.project, outside: got.outside, readWhileRunning: whileRunning })
          expect(got.outside, 'the running turn keeps its rights').toBe(suite.proveRed ? !MAY_WRITE[was].outside : MAY_WRITE[was].outside)
          expect(whileRunning, 'what the pill shows while the turn runs').toBe(was)
          judge(`mid-turn ${text}: the next turn`, w, next, await writeTurn(tui, w, outside))
        }
        judge('mid-turn: started Standard', w, 'standard', await writeTurn(tui, w, outside))
        await changed('/permissions :danger-full-access', 'standard', 'unrestricted')
        await changed('/permissions :workspace', 'unrestricted', 'standard')
      })
    }, CASE_MS)

    // -- #879: what config.toml gives a session whose line names neither its effort nor its approver ---------------
    // From the version that warns about those keys on -c (0.179.0), the one the app leaves a key out from.
    const FILES_FROM = !codexVersionAtLeast(VERSION, CODEX_C_WARNING_FROM)
    const two = (t: Turn) => ({ reviewer: t.rights.reviewer, effort: t.effort })
    const said = (reviewer: string, effort: string) => (suite.proveRed ? { reviewer: 'a deliberately wrong expectation', effort } : { reviewer, effort })
    const LOW_USER = ['model_reasoning_effort = "low"', 'approvals_reviewer = "user"']
    const HIGH_AUTO = ['model_reasoning_effort = "high"', 'approvals_reviewer = "auto_review"']

    it.skipIf(FILES_FROM)('#879: with neither key on the line the account\'s file gives both, a trusted project\'s outranks it, an untrusted one\'s does not', async () => {
      const alone = world()
      alone.config(HIGH_AUTO)
      expect(two(await oneTurn(alone, 'files: the account alone', { preset: 'standard', unkeyed: true }))).toEqual(said('auto_review', 'high'))
      const trusted = world()
      trusted.config(LOW_USER)
      trusted.projectConfig(HIGH_AUTO)
      expect(two(await oneTurn(trusted, 'files: a trusted project over the account', { preset: 'standard', unkeyed: true }))).toEqual(said('auto_review', 'high'))
      expect(two(await oneTurn(trusted, 'files: the app\'s keys over a trusted project', { preset: 'standard', effort: 'low' }))).toEqual(said('user', 'low'))
      const untrusted = world()
      untrusted.config(LOW_USER, { trust: 'untrusted' })
      untrusted.projectConfig(HIGH_AUTO)
      expect(two(await oneTurn(untrusted, 'files: an untrusted project does not count', { preset: 'standard', unkeyed: true }))).toEqual(said('user', 'low'))
    }, CASE_MS)

    it.skipIf(FILES_FROM)('#879 resumed: a conversation keeps its own approver and effort over every file; with a model named the file\'s effort counts', async () => {
      const w = world()
      w.config(LOW_USER)
      const a = await oneTurn(w, 'resume, files: first, keyed', { preset: 'approve-for-me', effort: 'high' })
      expect(two(a)).toEqual(said('auto_review', 'high'))
      expect(two(await oneTurn(w, 'resume, files: resumed with neither key', { preset: 'standard', unkeyed: true, resume: a.id! }))).toEqual(said('auto_review', 'high'))
      expect(two(await oneTurn(w, 'resume, files: resumed with a model named', { preset: 'standard', unkeyed: true, model: 'gpt-5.5', resume: a.id! }))).toEqual(said('auto_review', 'low'))
      expect(two(await oneTurn(w, 'resume, files: resumed with both keys', { preset: 'standard', effort: 'low', resume: a.id! }))).toEqual(said('user', 'low'))
    }, CASE_MS)

    it.skipIf(FILES_FROM)('#879: /new with and without the two keys on the line', async () => {
      for (const unkeyed of [true, false]) {
        const w = world()
        w.config(LOW_USER)
        await session(w, { preset: 'standard', effort: 'low', unkeyed }, async (tui) => {
          expect(two(await tui.turn())).toEqual(said('user', 'low'))
          w.config(HIGH_AUTO)
          await tui.type('/new')
          await sleep(2_000)
          const after = await tui.turn()
          record({ case: `/new, the line ${unkeyed ? 'without' : 'with'} the keys`, ...two(after) })
          expect(two(after)).toEqual(unkeyed ? said('auto_review', 'high') : said('user', 'low'))
        })
      }
    }, CASE_MS)

    // Recorded, not judged: what Codex saves of a pick, and what a file of a tab's own (--profile) would be.
    it.skipIf(FILES_FROM)('#879 reading: what a pick of the mode saves, and into which file', async () => {
      const w = world()
      w.config(['approvals_reviewer = "user"'])
      await session(w, { preset: 'standard' }, async (tui) => {
        await tui.turn()
        await tui.type('/permissions :approve-for-me')
        const after = await tui.turn()
        record({ case: 'a pick of Approve for me: what config.toml holds after it', ...two(after), config: w.saysAt('config.toml') })
      })
    }, CASE_MS)

    it.skipIf(FILES_FROM)('#879 reading: a profile file of one tab (--profile)', async () => {
      const w = world()
      w.config(LOW_USER)
      w.profile('ccc-tab-a', HIGH_AUTO)
      w.profile('ccc-tab-b', LOW_USER)
      const profile = (name: string) => ['--profile', name]
      await session(w, { preset: 'standard', unkeyed: true, words: profile('ccc-tab-a') }, async (tui) => {
        const first = await tui.turn()
        await tui.type('/permissions :workspace')
        const after = await tui.turn()
        record({ case: 'profile: a new conversation, then a pick in it', first: two(first), after: two(after), own: w.saysAt('ccc-tab-a.config.toml'), account: w.saysAt('config.toml'), other: w.saysAt('ccc-tab-b.config.toml') })
      })
      w.profile('ccc-tab-a', HIGH_AUTO)
      w.projectConfig(LOW_USER)
      record({ case: 'profile: under a trusted project\'s file', ...two(await oneTurn(w, 'profile under a trusted project', { preset: 'standard', unkeyed: true, words: profile('ccc-tab-a') })) })
      const v = world()
      v.config(LOW_USER)
      v.profile('ccc-tab-a', LOW_USER)
      const made = await oneTurn(v, 'profile resume: first, keyed', { preset: 'approve-for-me', effort: 'high' })
      record({ case: 'profile: a resume of a conversation with other values than the profile', ...two(await oneTurn(v, 'profile resume', { preset: 'standard', unkeyed: true, words: profile('ccc-tab-a'), resume: made.id! })) })
    }, CASE_MS)
  })
}
