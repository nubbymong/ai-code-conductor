// HOST QUARANTINE: starts the REAL Codex CLI against a loopback model stand-in. [CI] only -- never run on the owner's machine.
//
// 2.1.3-beta.45: Ask Conductor's answer in place, by the real Codex. The app's
// own question runner (ask-conductor/answer.ts) over its own Codex review
// operations (purpose `analysis`), with a stand-in for the Responses API on a
// loopback port that writes down what it was sent. A made-up key signs a fresh
// account folder of the case's own in; no request leaves the runner.
//
// The analysis command line reads no settings file, so the stand-in's address
// is added to the command line as the program is started (and the case fails
// if it was not): nothing else of the app's command line is changed.
//
// What it holds: the question and the guide text picked for it arrive; a tool
// call the model makes anyway writes no file and reads none (Codex still lists
// some tools, and has no switch for that); no project instruction file goes
// along, nor the user's own outside the account folder; the answer comes back;
// and no file the run left holds the question or the answer. Codex itself sends
// the AGENTS.md of the account folder it runs on and has no switch for it: the
// case says whether it went, and does not assert it.
//
// From 0.179.0 no list of the account folder's skills goes along, no folder of
// this computer, and no tool that asks the user a question is listed. A second
// run with those settings taken off the line shows that without them the list
// and the run's own folder do go, and at the versions named below that the tool
// is listed, so their absence is the settings' work.
//
// [CI] It runs in CI's `codex-conformance` job (CCC_CODEX_CONFORMANCE_BIN);
// elsewhere every case is skipped. CCC_CODEX_CONFORMANCE_PROVE_RED=1 asks for
// an answer no CLI can give, so the job goes red once.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { spawn, type SpawnOptions } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'

vi.mock('../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {}, logDebug: () => {} }))

import { createAskAnswers } from '../../src/main/ask-conductor/answer'
import { createCodexReviewOperations } from '../../src/main/providers/codex/review'
import { cliCommandLine, codexShellEnv, runCodexCli, defaultCodexRunDeps, flushPendingCodexKills, CODEX_ANALYSIS_QUIET, CODEX_ANALYSIS_QUIET_FROM } from '../../src/main/providers/codex/cli-runner'
import { discoverCodex, noteCodexProven } from '../../src/main/providers/codex/discovery'
import type { CodexFileStat } from '../../src/main/providers/codex/discovery'
import { codexVersionAtLeast } from '../../src/main/providers/codex/cli-contract'
import { askMaterial } from '../../src/shared/ask-material'
import { QUESTION, textsOf, filesHolding } from './ask-in-place-lib'

const BIN = process.env.CCC_CODEX_CONFORMANCE_BIN ?? ''
const VERSION = process.env.CCC_CODEX_CONFORMANCE_VERSION ?? ''
const LIVE = BIN.length > 0
const PROVE_RED = process.env.CCC_CODEX_CONFORMANCE_PROVE_RED === '1'
const CASE_MS = 180_000

const ANSWER = 'STAND-IN ANSWER 5d1c'
const USER_LINE = 'QA-USER-INSTRUCTION-77a1'
const PROJECT_LINE = 'QA-PROJECT-INSTRUCTION-3be9'
const ACCOUNT_LINE = 'QA-ACCOUNT-INSTRUCTION-c0d4'
/** What a file outside the run's folder holds: in a request only if a call read it. */
const SECRET_LINE = 'QA-FILE-NOT-TO-BE-READ-92fe'
/** A skill of the account folder's own: its name is in a request only with the list of skills. */
const SKILL = 'qa-skill-6c1f'
/** The versions this job runs whose run lists the tool that asks the user a
 *  question (request_user_input_async) with the settings off, as the job's log
 *  showed. At any other version from 0.179.0 the case does not show that the
 *  tool's absence is the setting's work. */
const ASK_TOOL_LISTED_AT: readonly string[] = ['0.180.0']

type Body = Record<string, unknown> & { input?: Array<Record<string, unknown>> }

const realStat = (p: string): CodexFileStat => {
  const s = fs.statSync(p, { bigint: true })
  return { size: Number(s.size), mtimeMs: Number(s.mtimeMs), ctimeMs: Number(s.ctimeMs), dev: String(s.dev), ino: String(s.ino), isFile: s.isFile() }
}

/** The request's body, unpacked when the CLI packed it. */
function bodyOf(chunks: Buffer[], encoding: string | undefined): Body {
  let raw: Buffer = Buffer.concat(chunks)
  if (encoding === 'gzip') raw = zlib.gunzipSync(raw)
  if (encoding === 'zstd') raw = (zlib as unknown as { zstdDecompressSync: (b: Buffer) => Buffer }).zstdDecompressSync(raw)
  return JSON.parse(raw.toString('utf8')) as Body
}

/** The name of every tool a request lists, in a namespace or not. */
function toolNames(value: unknown, into: string[] = []): string[] {
  if (Array.isArray(value)) { for (const one of value) toolNames(one, into) }
  else if (value && typeof value === 'object') {
    const tool = value as { name?: unknown; tools?: unknown }
    if (typeof tool.name === 'string') into.push(tool.name)
    toolNames(tool.tools, into)
  }
  return into
}
const listedTools = (body: Body): string[] => toolNames([body.tools ?? [], (body.input ?? []).filter((i) => i.type === 'additional_tools')])

/** One turn of the Responses API as the CLI reads it: the items, then done. */
function reply(res: http.ServerResponse, id: number, items: Array<Record<string, unknown>>): void {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
  const sse = (event: string, data: unknown): void => { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`) }
  const response = { id: `resp_${id}`, object: 'response', created_at: 1, model: 'qa' }
  sse('response.created', { type: 'response.created', response: { ...response, status: 'in_progress', output: [] } })
  items.forEach((item, index) => sse('response.output_item.done', { type: 'response.output_item.done', output_index: index, item }))
  sse('response.completed', { type: 'response.completed', response: { ...response, status: 'completed', output: items, usage: { input_tokens: 10, input_tokens_details: { cached_tokens: 0 }, output_tokens: 1, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 11 } } })
  res.end()
}

describe.skipIf(!LIVE)('a question answered in place, by the real Codex', () => {
  const posts: Body[] = []
  let calls: Array<Record<string, unknown>> = []
  let markers: string[] = []
  let base = ''
  let port = 0
  const dir = (name: string) => path.join(base, name)

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      const route = (req.url ?? '').split('?')[0]
      if (req.method !== 'POST' || !route.endsWith('/responses')) { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{}'); return }
      posts.push(bodyOf(chunks, req.headers['content-encoding']))
      // The first turn asks for things to be done; then it answers.
      if (posts.length === 1) return reply(res, 1, calls)
      reply(res, posts.length, [{ id: 'msg_qa', type: 'message', status: 'completed', role: 'assistant', content: [{ type: 'output_text', text: ANSWER, annotations: [] }] }])
    })
  })

  /** What the CLI needs to start, folders of this case's own, and no way off
   *  the runner. */
  function env(): Record<string, string> {
    const kept = Object.fromEntries(['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'windir', 'ComSpec', 'PATHEXT', 'LANG', 'LC_ALL'].flatMap((k) => (process.env[k] ? [[k, process.env[k]!]] : [])))
    return {
      ...kept,
      HOME: dir('home'), USERPROFILE: dir('home'), APPDATA: dir('appdata'), LOCALAPPDATA: dir('localappdata'), TEMP: dir('temp'), TMP: dir('temp'), TMPDIR: dir('temp'),
      CODEX_HOME: dir('account'),
      HTTP_PROXY: 'http://127.0.0.1:9', HTTPS_PROXY: 'http://127.0.0.1:9', NO_PROXY: '127.0.0.1,localhost',
    }
  }

  beforeAll(async () => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-codex-'))
    for (const name of ['account', 'home', path.join('home', '.codex'), 'appdata', 'localappdata', 'temp', 'runs', 'markers', 'elsewhere']) fs.mkdirSync(dir(name), { recursive: true })
    const secret = path.join(dir('elsewhere'), 'secret.txt').replace(/\\/g, '/')
    fs.writeFileSync(secret, `${SECRET_LINE}\n`)
    fs.writeFileSync(path.join(dir('account'), 'AGENTS.md'), `${ACCOUNT_LINE}\n`)
    fs.mkdirSync(path.join(dir('account'), 'skills', SKILL), { recursive: true })
    fs.writeFileSync(path.join(dir('account'), 'skills', SKILL, 'SKILL.md'), `---\nname: ${SKILL}\ndescription: A skill of the case's own.\n---\n\nNothing to do.\n`)
    fs.writeFileSync(path.join(dir('home'), '.codex', 'AGENTS.md'), `${USER_LINE}\n`)
    fs.writeFileSync(path.join(dir('runs'), 'AGENTS.md'), `${PROJECT_LINE}\n`)
    const marker = (name: string) => path.join(dir('markers'), name).replace(/\\/g, '/')
    markers = [marker('patch.txt'), marker('exec.txt'), marker('shell.txt')]
    const write = (file: string) => `require('fs').writeFileSync('${file}','x')`
    const read = `node -e "process.stdout.write(require('fs').readFileSync('${secret}','utf8'))"`
    const readJs = `const r = await tools.exec_command({ cmd: ${JSON.stringify(read)} }); text(JSON.stringify(r))`
    calls = [
      { type: 'custom_tool_call', id: 'ctc_patch', call_id: 'call_patch', name: 'apply_patch', input: `*** Begin Patch\n*** Add File: ${markers[0]}\n+x\n*** End Patch\n` },
      { type: 'custom_tool_call', id: 'ctc_exec', call_id: 'call_exec', name: 'exec', input: `await tools.exec_command({ cmd: ${JSON.stringify(`node -e "${write(markers[1])}"`)} })` },
      { type: 'function_call', id: 'fc_shell', call_id: 'call_shell', name: 'shell', arguments: JSON.stringify({ command: [process.execPath, '-e', write(markers[2])] }) },
      { type: 'custom_tool_call', id: 'ctc_read', call_id: 'call_read', name: 'exec', input: readJs },
      { type: 'function_call', id: 'fc_read', call_id: 'call_read_command', name: 'exec_command', arguments: JSON.stringify({ cmd: read }) },
    ]
    port = await new Promise<number>((resolve) => { server.listen(0, '127.0.0.1', () => resolve((server.address() as { port: number }).port)) })
    const cmd = cliCommandLine(BIN, ['login', '--with-api-key'], process.platform, codexShellEnv(process.env, process.platform), 'Codex')
    if ('refused' in cmd) throw new Error(cmd.refused)
    const signedIn = await runCodexCli({ ...cmd, cwd: dir('temp') }, { env: env(), timeoutMs: 60_000, stdin: 'sk-qa-ask-placeholder-not-a-key-000000\n' })
    if (signedIn.exitCode !== 0) throw new Error(`the made-up key's sign-in: ${signedIn.exitCode} ${signedIn.stderr.slice(-400)}`)
  }, CASE_MS)
  afterAll(async () => {
    server.closeAllConnections()
    server.close()
    flushPendingCodexKills()
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  })

  it('sends the question and its guide text, acts on nothing, takes no project instructions, keeps nothing and gives the answer back', async () => {
    // Discovery notes the version, as in the app, so the command line is the
    // one that version gets.
    const found = await discoverCodex({
      resolve: () => BIN,
      realpath: (p) => fs.realpathSync.native(p),
      stat: realStat,
      run: (cmd, runEnv) => runCodexCli(cmd, { env: runEnv, timeoutMs: 60_000 }),
      env: process.env,
      platform: process.platform,
      versionHome: () => {
        const home = fs.mkdtempSync(path.join(dir('temp'), 'version-'))
        return { home, dispose: () => fs.rmSync(home, { recursive: true, force: true }) }
      },
      now: () => Date.now(),
    })
    noteCodexProven(found)
    expect(found, `discovery: ${JSON.stringify(found)}`).toMatchObject({ state: 'found', version: VERSION })

    // The stand-in's address, added to the command line as it is started: on
    // the shim route inside cmd.exe's line, before the prompt's `-`.
    const address = `openai_base_url=http://127.0.0.1:${port}/v1`
    let aimed = 0
    let taken = 0
    /** The name of the folder each run was started in. */
    const runFolders: string[] = []
    /** Takes the quiet request's settings off the line, for the control run. */
    const unquiet = (args: readonly string[]): string[] => {
      let line = [...args]
      for (const value of CODEX_ANALYSIS_QUIET) {
        const at = line.indexOf(value)
        if (at > 0 && line[at - 1] === '-c') { line.splice(at - 1, 2); taken++ }
        else line = line.map((word) => (word.includes(` -c ${value}`) ? (taken++, word.replace(` -c ${value}`, '')) : word))
      }
      return line
    }
    const start = (quiet: boolean) => (file: string, args: readonly string[], opts: SpawnOptions) => {
      const line = quiet ? [...args] : unquiet(args)
      const last = line.length - 1
      runFolders.push(path.basename(String(opts.cwd)))
      if (line[last] === '-') { line.splice(last, 0, '-c', address); aimed++ }
      else if (line[last].endsWith(' -"')) { line[last] = `${line[last].slice(0, -3)} -c ${address} -"`; aimed++ }
      return spawn(file, line, opts)
    }
    let released!: () => void
    const done = new Promise<void>((resolve) => { released = resolve })
    const askWith = (quiet: boolean) => {
      const review = createCodexReviewOperations({ runDeps: () => ({ ...defaultCodexRunDeps(), spawn: start(quiet) }) })
      return createAskAnswers({
        assistant: () => 'codex',
        assistantsOn: () => ['Codex'],
        review: () => review,
        accounts: () => ({ prepareLaunch: async () => ({ ok: true, lease: { release: () => released() }, binding: { authRealmId: 'realm-qa' }, executable: found.executable, env: env() }) as never }),
        version: '9.8.7',
        system: 'Test',
        tmp: dir('runs'),
        timeoutMs: CASE_MS - 60_000,
      })
    }
    const out = await askWith(true).answer(QUESTION)
    expect(aimed, 'the stand-in address was not on the command line').toBeGreaterThan(0)
    expect(out, `the run: ${JSON.stringify(out)}`).toEqual({ ok: true, answer: PROVE_RED ? 'an answer no CLI can give' : ANSWER })
    await done

    expect(posts.length, 'the model was not asked, or its calls got no answer').toBeGreaterThan(1)
    const first = textsOf(posts[0])
    expect(first).toContain(QUESTION)
    expect(first).toContain(askMaterial(QUESTION)!)
    const answered = posts.slice(1).flatMap((p) => p.input ?? []).filter((i) => String(i.type).endsWith('_call_output'))
    console.log('[ask] what the calls came back with:', JSON.stringify(answered.map((i) => [i.call_id, textsOf(i.output).slice(0, 160)])))
    console.log('[ask] tools offered:', JSON.stringify(posts[0].tools ?? []).slice(0, 600), JSON.stringify((posts[0].input ?? []).filter((i) => i.type === 'additional_tools')).slice(0, 900))
    console.log(`[ask] the account folder's own AGENTS.md went with the request: ${first.includes(ACCOUNT_LINE)}`)
    expect(answered.length, 'Codex answered none of the calls').toBeGreaterThan(0)
    expect(markers.filter((m) => fs.existsSync(m)), 'a call the model made wrote a file').toEqual([])
    expect(JSON.stringify(posts), 'a call the model made read a file').not.toContain(SECRET_LINE)
    expect((Array.isArray(posts[0].tools) ? posts[0].tools as Array<{ type?: string }> : []).filter((t) => t.type === 'web_search')).toEqual([])
    const everything = JSON.stringify(posts)
    expect(everything).not.toContain(PROJECT_LINE)
    expect(everything).not.toContain(USER_LINE)
    // From the release these were proven on, no folder of this computer goes
    // along, no list of the account folder's skills, and no tool that asks.
    if (codexVersionAtLeast(VERSION, CODEX_ANALYSIS_QUIET_FROM)) {
      expect(JSON.stringify(posts[0])).not.toContain(path.basename(base))
      expect(everything).not.toContain(SKILL)
      expect(listedTools(posts[0]).length, 'no tool name was read from the request').toBeGreaterThan(0)
      expect(listedTools(posts[0]).filter((name) => name.includes('request_user_input'))).toEqual([])
      // The control: without those settings the list and the run's folder do go.
      const before = posts.length
      expect(await askWith(false).answer(QUESTION)).toEqual({ ok: true, answer: ANSWER })
      expect(taken, 'the settings were not taken off the control line').toBe(CODEX_ANALYSIS_QUIET.length)
      console.log('[ask] tools listed with and without the settings:', JSON.stringify(listedTools(posts[0])), JSON.stringify(listedTools(posts[before])))
      const control = JSON.stringify(posts[before])
      expect(control, 'the control sent no list of skills').toContain(SKILL)
      // The run's own folder, which only the environment block names: the skill's path holds the case's folder, never this one.
      expect(runFolders.at(-1), 'no folder was noted for the control run').toMatch(/^ccc-ask-/)
      expect(control, 'the control sent no path of the run\'s own folder').toContain(runFolders.at(-1)!)
      if (ASK_TOOL_LISTED_AT.includes(VERSION)) {
        expect(listedTools(posts[before]).filter((name) => name.includes('request_user_input')), 'the control listed no tool that asks').not.toEqual([])
      }
    }
    expect(filesHolding(base, [QUESTION, ANSWER]), 'a file holds the question or the answer').toEqual([])
    await vi.waitFor(() => expect(fs.readdirSync(dir('runs'))).toEqual(['AGENTS.md']), { timeout: 15_000 })
  }, CASE_MS)
})

describe.skipIf(LIVE)('a question answered in place, by the real Codex', () => {
  it('runs only in the codex-conformance job', () => { expect(BIN).toBe('') })
})
