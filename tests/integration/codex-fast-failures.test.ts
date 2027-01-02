// [CI] 2.1.3-beta.43, helpers left by a run, a reading before any mend: what stays running
// on Windows after a Codex exec run that fails at once, through the app's own
// runner (its settle, its tree scope and its leftovers step). 40 runs by npm's
// codex.cmd, as today, and 40 that start the native program npm's package
// holds, each batch counted against the process table taken before it. The
// model is a stand-in on a loopback port that refuses every request, set up
// with no websocket and no retries so a run fails at once; it is the run's
// proxy too, so no request leaves the runner: no sign-in, no key.
//
// It measures: it fails only when the reading could not be taken (a run that
// did not reach the stand-in, did not end by itself, or did not fail at once),
// never for what is left. Each run's time, and whether the app's leftovers
// step ran for it, is printed. The lines it prints start with `CODEX-FAST`.
//
// HOST QUARANTINE: this suite starts the REAL Codex CLI 80 times, lists the
// machine's processes and makes temp folders. It runs only in CI's
// `codex-conformance` job on Windows, which installs Codex from npm and sets
// CCC_CODEX_FAST_BIN. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { createRequire } from 'node:module'
import type { AddressInfo } from 'node:net'

const logged = vi.hoisted(() => [] as string[])
vi.mock('../../src/main/debug-logger', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/main/debug-logger')>()),
  logInfo: (m: string) => { logged.push(m) },
  logWarn: (m: string) => { logged.push(m) },
  logError: (m: string) => { logged.push(m) },
}))

import { codexCliEnv, codexCommandLine, codexShellEnv, makeCodexProcessLister, runCodexCli, defaultCodexRunDeps, CODEX_EXEC_EXIT_SETTLE_MS, type CodexProcessEntry, type CodexRunDeps } from '../../src/main/providers/codex'

const BIN = process.env.CCC_CODEX_FAST_BIN ?? ''
const VERSION = process.env.CCC_CODEX_FAST_VERSION ?? ''
const LIVE = process.platform === 'win32' && BIN.length > 0

const RUNS = 40
const AFTER_MS = 10_000
/** A run that fails at once ends in about a second; with retries it took seven. */
const AT_ONCE_MS = 2_000
/** The images a Codex run, its launcher and its helpers are made of. Everything
 *  else new in the table is printed too, apart from these. */
const OF_A_RUN = /^(codex[^\\/]*|node|cmd|conhost|git|git-remote-https|rg|bash|sh|pwsh|powershell)(\.exe)?$/i

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const say = (line: string) => {
  process.stdout.write(`CODEX-FAST ${line}\n`)
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `CODEX-FAST ${line}\n\n`)
}

/** The native program npm's package holds, found by the rule the package's own
 *  bin/codex.js uses: the platform package resolved from there, then its vendor
 *  folder. `dirs` is what codex.js puts on PATH beside it. */
function nativeOf(shim: string): { exe: string; dirs: string[] } {
  const launcher = path.join(path.dirname(shim), 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
  const platform = path.dirname(createRequire(launcher).resolve('@openai/codex-win32-x64/package.json'))
  const root = path.join(platform, 'vendor', 'x86_64-pc-windows-msvc')
  const exe = [path.join(root, 'bin', 'codex.exe'), path.join(root, 'codex', 'codex.exe')].find((f) => fs.existsSync(f))
  if (!exe) throw new Error(`npm's package holds no native codex.exe under ${root}`)
  return { exe, dirs: [path.join(root, 'codex-path'), path.join(root, 'path')].filter((d) => fs.existsSync(d)) }
}

describe.skipIf(!LIVE)('what a fast-failing Codex run leaves running on Windows', () => {
  const seen = { model: 0, other: 0, connect: 0 }
  const server = http.createServer((req, res) => {
    req.resume()
    const model = req.method === 'POST' && (req.url ?? '').split('?')[0].endsWith('/responses')
    if (model) seen.model++
    else seen.other++
    res.writeHead(model ? 400 : 404, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: { message: 'stand-in: refused', type: 'invalid_request_error' } }))
  })
  server.on('connect', (_req, socket) => { seen.connect++; socket.on('error', () => {}); socket.end('HTTP/1.1 400 Bad Request\r\n\r\n') })
  let base = ''
  let url = ''

  beforeAll(async () => {
    // Under the temp folder: the npm launcher runs guarded as a test's node
    // child is, and a Codex home anywhere else reads to it as a real one.
    base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-fast-')))
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  }, 60_000)

  afterAll(async () => {
    server.closeAllConnections()
    await new Promise<void>((r) => server.close(() => r()))
    // Only the folder this file made; a program still running may hold a file in it.
    try { if (/^ccc-fast-/.test(path.basename(base))) fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }) } catch { say(`the temp folder is still held`) }
  }, 60_000)

  async function batch(route: 'npm' | 'direct') {
    const native = nativeOf(BIN)
    const exe = route === 'npm' ? BIN : native.exe
    const home = path.join(base, `${route}-home`)
    const work = path.join(base, `${route}-work`)
    for (const d of [home, work]) fs.mkdirSync(d, { recursive: true })
    const env: Record<string, string> = { ...codexCliEnv(process.env, home, 'win32') }
    Object.assign(env, { CODEX_API_KEY: 'sk-made-up-for-the-stand-in-only', HTTPS_PROXY: url, HTTP_PROXY: url, ALL_PROXY: url, NO_PROXY: '127.0.0.1,localhost' })
    if (route === 'direct') {
      const name = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH'
      env[name] = [...native.dirs, env[name] ?? ''].join(';')
    }
    // The app's own line for a text-only analysis, which leaves the account's
    // settings file out, plus the overrides that make the stand-in its model:
    // a provider of its own, so no websocket, and no retries.
    const command = codexCommandLine(exe, 'analysis', 'win32', codexShellEnv(env, 'win32'))
    if ('refused' in command) throw new Error(command.refused)
    const extra = [
      'model_provider=standin', 'model_providers.standin.name=standin', `model_providers.standin.base_url=${url}/v1`,
      'model_providers.standin.wire_api=responses', 'model_providers.standin.request_max_retries=0', 'model_providers.standin.stream_max_retries=0',
    ].flatMap((setting) => ['-c', setting])
    const args = [...command.args]
    if (command.verbatim) args[args.length - 1] = args[args.length - 1].replace(/ -"$/, ` ${extra.join(' ')} -"`)
    else args.splice(args.length - 1, 0, ...extra)
    expect(args.join(' '), 'the override is on the line').toContain('model_provider=standin')

    const list = makeCodexProcessLister('win32', process.env.SystemRoot, { timeoutMs: 30_000 })!
    const key = (p: CodexProcessEntry) => `${p.pid}:${p.created ?? ''}`
    const before = new Set((await list()).map(key))
    const from = seen.model
    const logFrom = logged.length
    const codes = new Map<string, number>()
    const times: number[] = []
    let stepRan = 0
    let timedOut = 0
    for (let i = 0; i < RUNS; i++) {
      // The app's own runner and tree, with its leftovers step counted.
      const deps: CodexRunDeps = defaultCodexRunDeps()
      const step = deps.killTree.leftovers
      let steps = 0
      if (step) deps.killTree.leftovers = (child, window) => { steps++; return step(child, window) }
      const linesFrom = logged.length
      const at = Date.now()
      const r = await runCodexCli({ ...command, args, cwd: work }, { env, timeoutMs: 60_000, stdin: 'notes', maxOutput: 64 * 1024, settleAfterExitMs: CODEX_EXEC_EXIT_SETTLE_MS, killScope: 'tree' }, deps)
      if (r.killSettled) await r.killSettled
      const took = Date.now() - at
      times.push(took)
      if (r.timedOut) timedOut++
      const code = r.spawnError ? 'not started' : String(r.exitCode)
      codes.set(code, (codes.get(code) ?? 0) + 1)
      if (steps) stepRan++
      const ended = logged.slice(linesFrom).some((l) => l.includes('leftover kill of'))
      say(`${route} run ${i + 1}: exit ${code} after ${took} ms; leftovers step ${steps ? `ran${ended ? ' and ended something' : ''}` : 'did not run'}`)
      // What the first run said, so a reading that could not be taken says why.
      if (i === 0) say(`${route}: the first run ended ${code}; stdout ends ${JSON.stringify(r.stdout.slice(-400))}; stderr ends ${JSON.stringify(r.stderr.slice(-400))}`)
    }
    await sleep(AFTER_MS)
    const table = await list()
    const byPid = new Map(table.map((p) => [p.pid, p]))
    // The reader of this very table, and what it started, are not the runs'.
    const reader = new Set(table.filter((p) => p.ppid === process.pid && /^powershell(\.exe)?$/i.test(p.name)).map((p) => p.pid))
    const left = table.filter((p) => !before.has(key(p)) && !reader.has(p.pid) && !reader.has(p.ppid))
    const line = (p: CodexProcessEntry) => `${p.name} (pid ${p.pid}, parent ${p.ppid} ${byPid.get(p.ppid)?.name ?? 'ended'})`
    const ofARun = left.filter((p) => OF_A_RUN.test(p.name))
    const none = logged.slice(logFrom).filter((l) => l.includes('no leftover kill')).length
    const killed = logged.slice(logFrom).filter((l) => l.includes('leftover kill of')).length
    const sorted = [...times].sort((a, b) => a - b)
    const median = sorted[Math.floor(sorted.length / 2)]
    say(`${route} (Codex ${VERSION}): ${RUNS} runs, exit ${[...codes].map(([c, n]) => `${c} x${n}`).join(', ')}, median ${median} ms, longest ${sorted[sorted.length - 1]} ms, requests to the stand-in ${seen.model - from}; left after ${AFTER_MS / 1000} s: ${ofARun.length} of the images a run is made of, ${left.length - ofARun.length} others; leftovers step ran for ${stepRan} run(s), ended something ${killed} time(s), said it had nothing to end ${none} time(s)`)
    for (const p of ofARun) say(`${route}: left ${line(p)}`)
    if (left.length > ofARun.length) say(`${route}: other new processes ${left.filter((p) => !OF_A_RUN.test(p.name)).map((p) => p.name).join(', ')}`)
    expect(timedOut, 'every run ended by itself').toBe(0)
    expect(codes.has('0') || codes.has('not started'), 'every run started and failed').toBe(false)
    expect(seen.model - from, 'every run reached the stand-in (the first run\'s output says why not)').toBeGreaterThanOrEqual(RUNS)
    expect(median, 'the runs failed at once').toBeLessThanOrEqual(AT_ONCE_MS)
  }

  it('40 runs by the npm route', async () => { await batch('npm') }, 15 * 60_000)
  it('40 runs by the native program npm holds', async () => { await batch('direct') }, 15 * 60_000)
})
