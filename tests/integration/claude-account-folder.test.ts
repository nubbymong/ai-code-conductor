// HOST QUARANTINE: starts the real /bin/sh on the app's `account` script and the REAL Claude Code CLI against a loopback model stand-in, which makes its own tool calls. [CI] only -- never run on the owner's machine.
//
// #862: on another machine Claude Code asks before an agent works with its own saved tool results. The account's folder
// there reaches them through a link, and Claude Code's documentation says why that asks ("Protected paths",
// https://code.claude.com/docs/en/permission-modes#protected-paths, and "Symlinks",
// https://code.claude.com/docs/en/permissions#symlinks): in auto mode a write to a protected path goes to the classifier,
// but a write a link resolves to a protected path asks the user when the path Claude named is not itself protected.
//
// Each case here is one real run of the CLI in auto mode: it makes a large output (which Claude Code saves in its
// `projects` folder and names to the model), then works with that saved file. Read per call: whether the user was asked
// (the CLI's PermissionRequest hook fired), or the classifier was asked and let the call run.
//
// The cases named for the two names of the account folder read one thing more: whether calls on one file of the folder,
// named by the folder's own path, are answered alike under either name. They write nothing else of a run to the log.
//
// [CI] It runs in CI's `claude-conformance` job, on its Linux leg (the job sets CCC_CLAUDE_CONFORMANCE_BIN); elsewhere
// every case is skipped. No sign-in, no network beyond loopback, a made-up API key, and fresh folders for every case.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { scriptText } from '../../src/main/remote-helper/scripts'

const BIN = process.env.CCC_CLAUDE_CONFORMANCE_BIN ?? ''
const BASE = process.env.RUNNER_TEMP || ''
const LIVE = BIN.length > 0 && process.platform === 'linux'
if (LIVE && !BASE) throw new Error('RUNNER_TEMP is needed: the account script refuses a home under a folder others may write')

const API_KEY = 'sk-ant-qa-account-folder-placeholder-not-a-key-000000'
const D = '0123456789abcdef0123456789abcdef'
const I = 'fedcba9876543210fedcba9876543210'
const N = '00112233445566778899aabbccddeeff'
const PROFILE = 'profile-rcan43'
const SHARED = 'projects,memory,agents,skills,commands,plugins'
const RUN_MS = 180_000
/** The first version this test showed asking for the plain folder's write (CI, 2.1.357); 2.1.278, the floor, does not ask. */
const ASKS_FROM = '2.1.357'
const atLeast = (v: string, min: string): boolean => v.localeCompare(min, 'en', { numeric: true }) >= 0

// -- the model stand-in ----------------------------------------------------
type Block = Record<string, unknown>
const blocks = (c: unknown): Block[] => (typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? (c as Block[]) : [])
const textOf = (content: unknown): string => (typeof content === 'string' ? content : blocks(content).map((b) => (typeof b.text === 'string' ? b.text : typeof b.content === 'string' ? b.content : '')).join('\n'))

/** One run's script and what the stand-in saw of it. */
interface Run {
  /** The saved tool result the model was told of, as the CLI named it. */
  saved: string
  /** The call now waiting for its result: the classifier requests made meanwhile are its. */
  waiting: string | null
  /** The tool calls the stand-in makes, in this order. */
  steps: readonly Step[]
  /** For each scripted call: how often the classifier was asked about it, and the result the model got. */
  calls: Map<string, { name: string; input: Block; classified: number; result: string; error: boolean }>
  /** What went otherwise than scripted, for the log. */
  notes: string[]
  /** One line per request to the model. */
  shapes: string[]
}
let run: Run
let requests = 0

function reply(res: http.ServerResponse, body: Block, content: Block, stop: 'end_turn' | 'tool_use'): void {
  const id = ++requests
  const message = { id: `msg_rc_${id}`, type: 'message', role: 'assistant', model: body.model ?? 'rc', stop_sequence: null }
  if (body.stream !== true) {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ...message, content: [content], stop_reason: stop, usage: { input_tokens: 10, output_tokens: 1 } }))
    return
  }
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'request-id': `req_rc_${id}` })
  const sse = (event: string, data: unknown): void => { try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`) } catch { /* closed */ } }
  sse('message_start', { type: 'message_start', message: { ...message, content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 1 } } })
  if (content.type === 'text') {
    sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
    sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: content.text } })
  } else {
    sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: content.id, name: content.name, input: {} } })
    sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(content.input) } })
  }
  sse('content_block_stop', { type: 'content_block_stop', index: 0 })
  sse('message_delta', { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 10 } })
  sse('message_stop', { type: 'message_stop' })
  res.end()
}

/** One scripted tool call. */
interface Step { id: string; name: string; input: (saved: string) => Block }
const bashStep = (id: string, command: (saved: string) => string): Step => ({ id, name: 'Bash', input: (saved) => ({ command: command(saved), description: 'works with the file' }) })

/** A large output, which the CLI saves, then a print of some lines of it (the public report ran a `sed` line) and a write. */
const SAVED_OUTPUT: readonly Step[] = [
  bashStep('toolu_rc_make', () => 'seq 1 20000'),
  bashStep('toolu_rc_read', (f) => `sed -n 1,3p "${f}"`),
  bashStep('toolu_rc_write', (f) => `sed -i 1d "${f}"`),
]

/** Makes the scripted call `step`, and notes it as the one now waiting for its result. */
function call(res: http.ServerResponse, body: Block, step: Step): void {
  const input = step.input(run.saved)
  run.calls.set(step.id, { name: step.name, input, classified: 0, result: '', error: false })
  run.waiting = step.id
  return reply(res, body, { type: 'tool_use', id: step.id, name: step.name, input }, 'tool_use')
}

const standIn = http.createServer((req, res) => {
  const chunks: Buffer[] = []
  req.on('data', (c: Buffer) => chunks.push(c))
  req.on('end', () => {
    const route = (req.url ?? '').split('?')[0]
    if (route === '/v1/messages/count_tokens') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"input_tokens":1}'); return }
    if (req.method !== 'POST' || route !== '/v1/messages') { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{}'); return }
    let body: Block = {}
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Block } catch { body = {} }
    const say = (text: string): void => reply(res, body, { type: 'text', text }, 'end_turn')
    const tools = Array.isArray(body.tools) ? (body.tools as Array<{ name?: string }>).map((t) => String(t?.name ?? '')) : []
    const msgs = Array.isArray(body.messages) ? (body.messages as Array<{ role?: string; content?: unknown }>) : []
    // The auto mode classifier's own request is a side question of the CLI's: not streamed, offered no tool. It is answered
    // "allow", in the form it asks for: a severity grade (2.1.357), or block yes or no.
    const classifier = body.stream !== true && tools.length === 0
    // Each request's shape, and a side question's first and last words, for the log: one read wrongly must be seen in it.
    const words = (s: string): string => s.replace(/\s+/g, ' ')
    const system = blocks(body.system).map((b) => String(b.text ?? '')).join(' ')
    const end = textOf(msgs[msgs.length - 1]?.content)
    run.shapes.push(`${classifier ? 'classifier' : 'turn'} stream=${body.stream === true} tools=${tools.length} max=${String(body.max_tokens)}` +
      (classifier ? ` stop=${JSON.stringify(body.stop_sequences ?? null)} end=[${words(end).slice(-120)}]` : ''))
    if (classifier) {
      const call = run.waiting ? run.calls.get(run.waiting) : undefined
      if (call) call.classified++
      else run.notes.push('a classifier request with no scripted call waiting')
      return say(`${system} ${end}`.includes('<severity>') ? '<severity>1</severity>' : '<block>no</block>')
    }
    if (body.stream !== true || !tools.includes('Bash')) return say('ok')
    const last = blocks([...msgs].reverse().find((m) => m?.role === 'user')?.content)
    const result = last.find((b) => b.type === 'tool_result' && typeof b.tool_use_id === 'string' && b.tool_use_id.startsWith('toolu_rc_'))
    if (!result) {
      if (!textOf(last).includes('rc probe')) return say('ok')
      return call(res, body, run.steps[0])
    }
    const answered = String(result.tool_use_id)
    const got = typeof result.content === 'string' ? result.content : textOf(result.content)
    const made = run.calls.get(answered)
    if (made) { made.result = got.slice(0, 600); made.error = result.is_error === true }
    if (answered === 'toolu_rc_make') {
      const m = /saved to:\s*(\S+)/.exec(got)
      if (!m) { run.notes.push(`the large output was not saved: ${got.slice(0, 200)}`); return say('rc no saved file') }
      run.saved = m[1]
    }
    const next = run.steps[run.steps.findIndex((s) => s.id === answered) + 1]
    if (!next) { run.waiting = null; return say('rc done') }
    return call(res, body, next)
  })
})

// -- the folders -----------------------------------------------------------
interface Home { home: string; work: string; account: string }
let root = ''
let count = 0
let port = 0

const owned = (dir: string): void => { fs.mkdirSync(dir, { recursive: true }); fs.chmodSync(dir, 0o700) }

/** A host user's home with Claude Code's own folder, this install's device folder, and the account's folder as the app's
 *  own `account` script makes it at a sign-in: with no second name (`-`, as every version before #862 made it), or
 *  with the one named. */
function remoteHome(link = '-'): Home {
  const home = path.join(root, `h${++count}`)
  for (const d of [home, path.join(home, '.claude'), path.join(home, '.aicc'), path.join(home, '.aicc', D), path.join(home, 'work')]) owned(d)
  fs.writeFileSync(path.join(home, '.aicc', D, 'owner'), `aicc-owner 1 ${D} ${I}\n`)
  const r = spawnSync('/bin/sh', ['-c', scriptText('account'), 'aicc', N, D, I, PROFILE, 'make', '.claude', SHARED, 'CLAUDE.md', 'settings.json', 'keep', 'any', link, '-'],
    { env: { HOME: home, PATH: '/usr/bin:/bin' }, encoding: 'utf8', timeout: 30_000 })
  expect(r.stdout.split('\n').filter((l) => l.startsWith(`AICC-RESULT ${N} end`)), r.stderr).toEqual([`AICC-RESULT ${N} end ok`])
  return { home, work: path.join(home, 'work'), account: path.join(home, '.aicc', 'accounts', PROFILE) }
}

/** This computer's layout: the account's config folder is `<its folder>/.claude`, its `projects` a link into `~/.claude`. */
function hereHome(): Home {
  const home = path.join(root, `h${++count}`)
  const account = path.join(home, 'account-profiles', PROFILE, '.claude')
  for (const d of [home, path.join(home, '.claude'), path.join(home, '.claude', 'projects'), account, path.join(home, 'work')]) owned(d)
  fs.symlinkSync(path.join(home, '.claude', 'projects'), path.join(account, 'projects'))
  return { home, work: path.join(home, 'work'), account }
}

// -- one run of the CLI ----------------------------------------------------
interface Outcome {
  saved: string
  mode: string
  version: string
  /** `asked`: the CLI was about to show the user a permission question. `by`: what refused a call that was refused. */
  calls: Record<string, { asked: boolean; by: string | null; classified: boolean; ran: boolean; result: string }>
  /** What each question offered to allow from then on. */
  offered: Offer[]
}
interface Offer { type?: string; behavior?: string; mode?: string; directories?: string[]; rules?: Array<{ toolName: string; ruleContent?: string }> }

/** `quiet`: nothing of the run is written to the log. `permissions`: what the run's settings allow besides, as a
 *  settings file keeps an answer given earlier. */
async function claude(label: string, h: Home, configDir: string, { mode = 'auto', steps = SAVED_OUTPUT, quiet = false, permissions = {} }: { mode?: string; steps?: readonly Step[]; quiet?: boolean; permissions?: Block } = {}): Promise<Outcome> {
  run = { saved: '', waiting: null, steps, calls: new Map(), notes: [], shapes: [] }
  const asked = path.join(h.home, `asked-${++count}.jsonl`)
  const settings = path.join(h.home, 'rc-settings.json')
  // The CLI's own hook for "about to show a permission question"; it answers nothing, so the CLI does as it would.
  fs.writeFileSync(settings, JSON.stringify({ permissions, hooks: { PermissionRequest: [{ matcher: '', hooks: [{ type: 'command', command: `cat >> '${asked}'; echo >> '${asked}'` }] }] } }))
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: h.home, LANG: 'C.UTF-8', SHELL: '/bin/bash', TERM: 'dumb',
    CLAUDE_CONFIG_DIR: configDir, ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ANTHROPIC_API_KEY: API_KEY,
    DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    CLAUDE_CODE_AUTO_MODE_SERVER: '0', NO_PROXY: '127.0.0.1',
  }
  const out = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(BIN, ['-p', 'rc probe: make the output and work with it', '--permission-mode', mode, '--output-format', 'stream-json', '--verbose', '--settings', settings, '--allowedTools', 'Bash(seq *)'],
      { cwd: h.work, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d: Buffer) => { stdout += d.toString('utf8') })
    child.stderr.on('data', (d: Buffer) => { stderr += d.toString('utf8') })
    const timer = setTimeout(() => child.kill('SIGKILL'), RUN_MS)
    child.on('error', reject)
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, stdout, stderr }) })
  })
  const messages = out.stdout.split('\n').flatMap((l) => { try { return [JSON.parse(l) as Block] } catch { return [] } })
  const init = messages.find((m) => m.type === 'system' && m.subtype === 'init')
  const denied = messages.filter((m) => m.type === 'system' && m.subtype === 'permission_denied')
  const end = messages.find((m) => m.type === 'result')
  const hook = fs.existsSync(asked) ? fs.readFileSync(asked, 'utf8').split('\n').filter((l) => l.trim().length > 0) : []
  const calls: Outcome['calls'] = {}
  const askedFor = hook.flatMap((l) => { try { return [JSON.parse(l) as { tool_name?: string; tool_input?: Block; permission_suggestions?: Offer[] }] } catch { return [] } })
  const target = (input: Block | undefined): unknown => input?.command ?? input?.file_path
  for (const [id, c] of run.calls) {
    const refusal = denied.find((m) => m.tool_use_id === id)
    calls[id.replace('toolu_rc_', '')] = {
      asked: askedFor.some((a) => a.tool_name === c.name && target(a.tool_input) === target(c.input)),
      by: refusal ? String(refusal.decision_reason_type) : null,
      classified: c.classified > 0, ran: !c.error && c.result.length > 0, result: c.result,
    }
  }
  const offered = askedFor.flatMap((a) => a.permission_suggestions ?? [])
  const outcome: Outcome = { saved: run.saved, mode: String(init?.permissionMode), version: String(init?.claude_code_version), calls, offered }
  if (quiet) return outcome
  // What a reader of the job's log needs to check the outcome by eye: the runner's own temporary paths, nothing else.
  console.log(`[account-folder] ${label}: exit ${out.code}, mode ${String(init?.permissionMode)}, config folder ${configDir.slice(h.home.length)}`)
  console.log(`[account-folder] ${label}: saved output named ${run.saved.slice(h.home.length)}`)
  for (const [k, v] of Object.entries(calls)) console.log(`[account-folder] ${label}: ${k}: asked=${v.asked} by=${String(v.by)} classifier=${v.classified} ran=${v.ran} :: ${v.result.replace(/\s+/g, ' ').slice(0, 300)}`)
  for (const m of denied) console.log(`[account-folder] ${label}: denied ${JSON.stringify(m).split(h.home).join('~').slice(0, 600)}`)
  console.log(`[account-folder] ${label}: hook lines ${hook.length}: ${hook.join(' | ').split(h.home).join('~').slice(0, 1200)}`)
  console.log(`[account-folder] ${label}: denials in the result ${JSON.stringify(end?.permission_denials ?? null).split(h.home).join('~').slice(0, 600)}`)
  console.log(`[account-folder] ${label}: requests ${run.shapes.join(' | ').split(h.home).join('~').slice(0, 2500)}`)
  if (run.notes.length > 0) console.log(`[account-folder] ${label}: notes ${run.notes.join(' | ').split(h.home).join('~').slice(0, 600)}`)
  if (out.code !== 0 || !init) console.log(`[account-folder] ${label}: stderr ${out.stderr.slice(0, 1500)}; stdout ${out.stdout.slice(0, 1500)}`)
  return outcome
}

beforeAll(async () => {
  if (!LIVE) return
  root = fs.mkdtempSync(path.join(BASE, 'aicc-account-folder-'))
  fs.chmodSync(root, 0o700)
  port = await new Promise<number>((resolve) => { standIn.listen(0, '127.0.0.1', () => resolve((standIn.address() as { port: number }).port)) })
}, 60_000)
afterAll(() => {
  if (!LIVE) return
  standIn.close()
  if (BASE && root.startsWith(path.join(BASE, 'aicc-account-folder-'))) fs.rmSync(root, { recursive: true, force: true })
})

describe.skipIf(!LIVE)('#862: the real Claude Code and an account folder that reaches its saved results through a link', () => {
  /** Each layout's run, made once. */
  const seen: Partial<Record<'linked' | 'here' | 'named', Outcome>> = {}

  it('the cause: in a folder with no .claude in its path, a line on a saved result asks the user', async () => {
    const h = remoteHome()
    const o = await claude('a machine, the folder itself', h, h.account)
    seen.linked = o
    expect(o.mode).toBe('auto')
    expect(o.saved.startsWith(`${h.account}/projects/`)).toBe(true)
    expect(o.calls.read).toMatchObject({ asked: false, classified: true, ran: true })
    // Between the floor and ASKS_FROM nothing is claimed: the log above says what that version did.
    if (atLeast(o.version, ASKS_FROM)) expect(o.calls.write).toMatchObject({ asked: true, by: 'safetyCheck', classified: false, ran: false })
    else if (o.version === '2.1.278') expect(o.calls.write).toMatchObject({ asked: false, ran: true })
  }, RUN_MS + 30_000)

  it('on this computer, where the path holds .claude, the classifier decides and the user is not asked', async () => {
    const h = hereHome()
    const o = await claude('this computer', h, h.account)
    seen.here = o
    expect(o.mode).toBe('auto')
    expect(o.saved.startsWith(`${h.account}/projects/`)).toBe(true)
    expect(o.calls.read).toMatchObject({ asked: false, classified: true, ran: true })
    expect(o.calls.write).toMatchObject({ asked: false, classified: true, ran: true })
  }, RUN_MS + 30_000)

  it('the same folder under the name the app\'s script gives it (a link to itself) is decided as here', async () => {
    const h = remoteHome('.claude')
    expect(fs.readlinkSync(path.join(h.account, '.claude'))).toBe('.')
    const named = path.join(h.account, '.claude')
    const o = await claude('a machine, the folder named with .claude', h, named)
    seen.named = o
    expect(o.mode).toBe('auto')
    // The CLI names the saved output by the folder it was given, not by where the link leads.
    expect(o.saved.startsWith(`${named}/projects/`)).toBe(true)
    expect(o.calls.read).toMatchObject({ asked: false, classified: true, ran: true })
    expect(o.calls.write).toMatchObject({ asked: false, classified: true, ran: true })
    // And each of the two calls is answered as on this computer.
    if (seen.here) {
      expect([o.calls.read.asked, o.calls.read.classified]).toEqual([seen.here.calls.read.asked, seen.here.calls.read.classified])
      expect([o.calls.write.asked, o.calls.write.classified]).toEqual([seen.here.calls.write.asked, seen.here.calls.write.classified])
    }
  }, RUN_MS + 30_000)

  // Calls on one file of the account's folder, named by the folder's own path, under each name of the folder: the
  // folder itself, as every version before gave it, and the name the app gives it now. The work folder is the home folder.
  for (const mode of ['acceptEdits', 'auto']) {
    it(`the two names of the account folder are answered alike (${mode})`, async () => {
      const outcomes: Outcome[] = []
      for (const link of ['-', '.claude']) {
        const h = remoteHome(link)
        const file = path.join(h.account, 'settings.json')
        fs.writeFileSync(file, '{"cleanupPeriodDays": 30}\n', { mode: 0o600 })
        const steps: readonly Step[] = [
          { id: 'toolu_rc_open', name: 'Read', input: () => ({ file_path: file }) },
          { id: 'toolu_rc_edit', name: 'Edit', input: () => ({ file_path: file, old_string: '30', new_string: '31' }) },
          { id: 'toolu_rc_whole', name: 'Write', input: () => ({ file_path: file, content: '{"cleanupPeriodDays": 32}\n' }) },
          bashStep('toolu_rc_line', () => `sed -i 's/3[0-9]/33/' "${file}"`),
        ]
        outcomes.push(await claude('', { ...h, work: h.home }, link === '-' ? h.account : path.join(h.account, link), { mode, steps, quiet: true }))
      }
      const [first, second] = outcomes.map((o) => JSON.stringify(Object.entries(o.calls).map(([k, c]) => [k, c.asked, c.classified, c.ran])))
      console.log(`[account-folder] the two names, ${outcomes[0].version}, ${mode}: ${first === second ? 'alike' : 'not alike'}`)
      // Both runs were in the mode asked for, made all four calls, and the first of them read the file.
      for (const o of outcomes) expect([o.mode, Object.keys(o.calls).length, o.calls.open.ran]).toEqual([mode, 4, true])
      expect(first === second).toBe(true)
    }, 2 * RUN_MS + 60_000)
  }

  // The known issue's workaround, on the folder's own name (what a Mac's CLI is given): what the question offers to
  // always allow, kept as a settings file keeps it, and the next session in that project. And the same with every folder
  // the saved results are under, more than any one question offers.
  it('what the question offers to always allow, kept: what the next session is asked', async () => {
    const h = remoteHome()
    const first = await claude('the folder itself, to see what is offered', h, h.account)
    // With nothing offered, the next session would be given nothing to keep and the case would test nothing.
    if (atLeast(first.version, ASKS_FROM)) expect(first.offered).not.toHaveLength(0)
    const kept: Record<string, unknown[]> = {}
    for (const o of first.offered) {
      if (o.type === 'addDirectories') kept.additionalDirectories = [...(kept.additionalDirectories ?? []), ...(o.directories ?? [])]
      if (o.type === 'addRules') kept[o.behavior ?? 'allow'] = [...(kept[o.behavior ?? 'allow'] ?? []), ...(o.rules ?? []).map((r) => (r.ruleContent ? `${r.toolName}(${r.ruleContent})` : r.toolName))]
    }
    console.log(`[account-folder] offered ${JSON.stringify(first.offered).split(h.home).join('~')}`)
    const next = await claude('the folder itself, the next session with that kept', h, h.account, { permissions: kept })
    const all = [path.join(h.account, 'projects'), path.join(h.home, '.claude', 'projects')]
    const wide = await claude('the folder itself, every folder of the saved results allowed', h, h.account, { permissions: { additionalDirectories: all, allow: all.map((f) => `Edit(/${f}/**)`) } })
    // Neither spares the next session its question, so the known issue offers no such way round.
    if (atLeast(next.version, ASKS_FROM)) {
      expect(next.calls.write).toMatchObject({ asked: true, by: 'safetyCheck' })
      expect(wide.calls.write).toMatchObject({ asked: true, by: 'safetyCheck' })
    }
  }, 3 * RUN_MS + 30_000)

  it('the CLI finds the same sign-in under either name, so no account signs in again', () => {
    const h = remoteHome('.claude')
    // Made-up sign-in files, as a sign-in leaves them there; `auth status` only reads them.
    fs.writeFileSync(path.join(h.account, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'rc@example.invalid', organizationUuid: '00000000-0000-4000-8000-000000000000' } }), { mode: 0o600 })
    fs.writeFileSync(path.join(h.account, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'made-up-not-a-token', refreshToken: 'made-up-not-a-token', expiresAt: 4102444800000, scopes: ['user:inference', 'user:profile'], subscriptionType: 'max' } }), { mode: 0o600 })
    const status = (configDir: string): Block => {
      // Every way out is a closed port: nothing made up is ever sent anywhere.
      const env = { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: h.home, LANG: 'C.UTF-8', CLAUDE_CONFIG_DIR: configDir, HTTPS_PROXY: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9', DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }
      const r = spawnSync(BIN, ['auth', 'status', '--json'], { cwd: h.work, env, encoding: 'utf8', timeout: 60_000 })
      console.log(`[account-folder] auth status, config folder ${configDir.slice(h.home.length)}: exit ${r.status} ${r.stdout.replace(/\s+/g, ' ').split(h.home).join('~').slice(0, 400)}`)
      return JSON.parse(r.stdout) as Block
    }
    const plain = status(h.account)
    const named = status(path.join(h.account, '.claude'))
    expect(plain).toMatchObject({ loggedIn: true, email: 'rc@example.invalid' })
    // The same account, plan and method; only the two folders it echoes are by the name it was given.
    const link = path.join(h.account, '.claude')
    expect(named).toEqual({ ...plain, configDirectory: link, projectsDirectory: path.join(link, 'projects') })
    // Nothing of a sign-in is written anywhere but the account's folder.
    expect(fs.existsSync(path.join(h.home, '.claude.json'))).toBe(false)
    expect(fs.existsSync(path.join(h.home, '.claude', '.credentials.json'))).toBe(false)
  }, RUN_MS + 30_000)
})
