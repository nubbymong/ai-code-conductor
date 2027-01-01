/**
 * [host] The Codex stand-in of the Feature Guide recordings
 * (scripts/readme-shots/stage/fake-guide-codex.js) is read by the app's own
 * readers: its screen as ready, busy or blocked, its rollout as a conversation
 * with a context window and limits, its model list, its usage replies, its
 * text-only run, and its hooks (run as the app's forwarder is run).
 *
 * The stand-in runs as a child process from a folder of the test's own, as
 * seed.js lays it out, with a home and a Codex home of the test's own. Nothing
 * leaves the machine: it opens no connection.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { Terminal } from '@xterm/headless'
import { readCodexScreen, readXtermScreen, codexTitleBusy } from '../../../src/shared/codex-screen'
import { parseCodexRollout } from '../../../src/main/providers/codex/telemetry'
import { parseCodexModelCatalogue } from '../../../src/main/providers/codex/model-catalogue'
import { normaliseCodexRateLimits } from '../../../src/main/providers/codex/rate-limits'
import { parseCodexExecEvents } from '../../../src/main/providers/codex/review'
import { CODEX_MAX_TESTED_VERSION, CODEX_MIN_SUPPORTED_VERSION } from '../../../src/main/providers/codex/cli-contract'
import { wholeJsonLines } from '../../helpers/whole-json-lines'

const STAGE_DIR = resolve(__dirname, '..', '..', '..', 'scripts', 'readme-shots', 'stage')
const SESSION = 'd1b3f5a62e0c4b79d5f3a7b8'

let root: string
let bin: string
let codexHome: string
let work: string
let hookScript: string
let hookLog: string
const children: ChildProcessWithoutNullStreams[] = []

beforeAll(() => {
  // The real path: a stand-in writes the folder it runs in as the system knows
  // it, and a temp folder can stand behind a link (macOS) or a short name.
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'fake-guide-codex-')))
  bin = join(root, 'bin')
  codexHome = join(root, 'codex-home')
  work = join(root, 'work')
  for (const d of [bin, codexHome, work]) mkdirSync(d, { recursive: true })
  for (const f of ['fake-codex.js', 'fake-guide-codex.js', 'fake-claude.js', 'fake-guide.js', 'fake-mode.js', 'content.js']) copyFileSync(join(STAGE_DIR, f), join(bin, f))
  hookScript = join(root, 'hook.js')
  hookLog = join(root, 'hook.log')
  writeFileSync(hookScript, `const fs=require('fs');let b='';process.stdin.on('data',(d)=>{b+=d});process.stdin.on('end',()=>fs.appendFileSync(${JSON.stringify(hookLog)},b+'\\n'))`)
})

afterAll(async () => {
  // Each session's folder is its process's current folder: wait for the end of each before removing it.
  await Promise.all(children.map((c) => new Promise<void>((done) => {
    if (c.exitCode !== null || c.signalCode !== null) return done()
    c.once('close', () => done())
    c.kill()
  })))
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

function stage(states: Record<string, string> = {}, extra: Record<string, unknown> = {}): void {
  writeFileSync(join(bin, 'fake-stage.json'), JSON.stringify({ mode: 'guide', root, home: join(root, 'home'), guide: { theme: 'dark', states, ...extra } }))
}

const env = () => ({
  ...process.env,
  CODEX_HOME: codexHome,
  CLAUDE_MULTI_SESSION_ID: SESSION,
  CCC_E2E_DATA_DIR: join(root, 'e2e-data'),
  HOME: join(root, 'home'),
  USERPROFILE: join(root, 'home'),
  APPDATA: join(root, 'appdata'),
  LOCALAPPDATA: join(root, 'localappdata'),
})

function start(args: string[]): ChildProcessWithoutNullStreams {
  const child = spawn(process.execPath, [join(bin, 'fake-codex.js'), ...args], { cwd: work, env: env() })
  children.push(child)
  return child
}

/** Run to the end, with `input` on stdin. */
function run(args: string[], input = ''): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((done, fail) => {
    const child = start(args)
    let out = ''
    let err = ''
    child.stdout.on('data', (d) => { out += String(d) })
    child.stderr.on('data', (d) => { err += String(d) })
    child.on('error', fail)
    child.on('close', (code) => done({ code, out, err }))
    child.stdin.end(input)
  })
}

/** A session on a headless terminal of the app's own kind, read by the app's reader. */
function session(args: string[] = []) {
  const child = start(args)
  // The console turns the line feed into a new line, as ConPTY does for a session.
  const term = new Terminal({ cols: 120, rows: 40, allowProposedApi: true, convertEol: true })
  let title = ''
  term.onTitleChange((t) => { title = t })
  let written: Promise<void> = Promise.resolve()
  child.stdout.on('data', (d) => { written = written.then(() => new Promise<void>((r) => term.write(String(d), () => r()))) })
  const read = () => readCodexScreen(readXtermScreen(term), null, { title })
  const text = () => readXtermScreen(term).map((l) => l.text).join('\n')
  const until = async (what: string, want: () => boolean, ms = 8000) => {
    const t0 = Date.now()
    while (!want()) {
      await written
      if (Date.now() - t0 > ms) throw new Error(`waited for ${what}; the screen is:\n${text()}`)
      await new Promise((r) => setTimeout(r, 40))
    }
  }
  return { child, read, text, title: () => title, until, type: (s: string) => child.stdin.write(s) }
}

// Whole lines only: a hook may be writing its own while this looks.
const hooks = () => (existsSync(hookLog) ? wholeJsonLines(readFileSync(hookLog, 'utf8')) as Array<Record<string, any>> : [])
const hookArgs = () => {
  // As the app writes a command that ends in a quote: a TOML basic string.
  const toml = JSON.stringify(`node '${hookScript}'`)
  return ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PermissionRequest', 'Stop']
    .flatMap((ev) => ['-c', `hooks.${ev}=[{hooks=[{type='command',command=${toml},timeout=10,async=true}]}]`])
}

const rollouts = (): string[] => {
  const out: string[] = []
  const walk = (d: string) => {
    if (!existsSync(d)) return
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name))
      else out.push(join(d, e.name))
    }
  }
  walk(join(codexHome, 'sessions'))
  return out
}

describe('the answers to the runs that are not a session', () => {
  it('a version the app takes, signed in', async () => {
    stage()
    const version = await run(['--version'])
    expect(version.code).toBe(0)
    const v = /^codex-cli (\d+)\.(\d+)\.(\d+)\s*$/.exec(version.out)!
    const asNumber = (s: string) => s.split('.').reduce((n, p) => n * 1000 + Number(p), 0)
    expect(asNumber(`${v[1]}.${v[2]}.${v[3]}`)).toBeGreaterThanOrEqual(asNumber(CODEX_MIN_SUPPORTED_VERSION))
    expect(asNumber(`${v[1]}.${v[2]}.${v[3]}`)).toBeLessThanOrEqual(asNumber(CODEX_MAX_TESTED_VERSION))
    const signed = await run(['login', 'status'])
    expect(signed.code).toBe(0)
    expect(signed.err).toContain('Logged in')
  })

  it('a model list the app reads', async () => {
    const got = await run(['debug', 'models', '--bundled'])
    expect(got.code).toBe(0)
    expect(parseCodexModelCatalogue(got.out)!.map((m) => m.id)).toContain('gpt-5.5')
  })

  it('usage replies the app reads', async () => {
    const got = await run(['app-server'], [
      JSON.stringify({ id: 1, method: 'initialize', params: {} }),
      JSON.stringify({ method: 'initialized' }),
      JSON.stringify({ id: 2, method: 'account/rateLimits/read' }),
    ].join('\n') + '\n')
    const replies = got.out.split('\n').filter(Boolean).map((l) => JSON.parse(l))
    expect(replies.map((r) => r.id)).toEqual([1, 2])
    const now = Date.now()
    const reading = normaliseCodexRateLimits(replies[1].result, 'app-server', now, now)
    expect(reading).not.toBeNull()
  })

  it('a text-only run the app reads', async () => {
    const got = await run(['exec', '--json', '--ephemeral', '--skip-git-repo-check', '-'], 'Look at this change.\n')
    expect(got.code).toBe(0)
    const outcome = parseCodexExecEvents(got.out)
    expect(outcome.error).toBeUndefined()
    expect(outcome.text).toBeTruthy()
    expect(outcome.usage!.inputTokens).toBeGreaterThan(0)
  })

  it('what it does not know ends with a code, and draws nothing', async () => {
    const got = await run(['frobnicate'])
    expect(got.code).not.toBe(0)
    expect(got.out).toBe('')
  })
})

describe('a session', () => {
  it('rests ready, takes a prompt, works, and tells the app by its hooks and its rollout', async () => {
    stage()
    const s = session(['-m', 'gpt-5.5', '-c', 'model_reasoning_effort=high', ...hookArgs()])
    await s.until('a ready prompt', () => s.read().screen === 'ready')
    expect(s.text()).toContain('gpt-5.5 high ·')
    expect(codexTitleBusy(s.title())).toBe(false)
    expect(hooks()).toEqual([])

    s.type('run the tests\r')
    await s.until('a turn', () => s.read().screen === 'busy')
    expect(codexTitleBusy(s.title())).toBe(true)
    await s.until('the turn to tell of a tool', () => hooks().some((h) => h.hook_event_name === 'PostToolUse'))
    const names = hooks().map((h) => h.hook_event_name)
    expect(names.slice(0, 2)).toEqual(['SessionStart', 'UserPromptSubmit'])
    expect(names).toContain('PreToolUse')

    const started = hooks()[0]
    expect(started.transcript_path).toBe(rollouts()[0])
    const rollout = parseCodexRollout(readFileSync(started.transcript_path, 'utf8'))
    expect(rollout.meta.id).toBe(started.session_id)
    expect(rollout.meta.cwd).toBe(work)
    expect(rollout.meta.model).toBe('gpt-5.5')
    expect(rollout.meta.reasoningEffort).toBe('high')
    expect(rollout.contextWindow).toBeGreaterThan(0)
    expect(rollout.tokenCounts.length).toBeGreaterThan(0)
    expect(rollout.allowance).not.toBeNull()
    s.child.kill()
  }, 20000)

  it('asks, when the walk wants it to need you: nothing is typed into that screen', async () => {
    rmSync(hookLog, { force: true })
    stage({ [SESSION]: 'needs-you' })
    const s = session(hookArgs())
    await s.until('the question', () => s.read().screen === 'blocked')
    await s.until('the request to reach the app', () => hooks().some((h) => h.hook_event_name === 'PermissionRequest'))
    s.child.kill()
  }, 20000)

  it('works from the start, when the walk wants it working', async () => {
    stage({ [SESSION]: 'working' })
    const s = session()
    await s.until('a turn', () => s.read().screen === 'busy')
    s.child.kill()
  }, 20000)

  it('resumes a conversation of its home, and shows what was said', async () => {
    const id = '0199f0aa-1111-7222-8333-444455556666'
    const dir = join(codexHome, 'sessions', '2026', '12', '01')
    mkdirSync(dir, { recursive: true })
    const at = '2026-12-01T10:00:00.000Z'
    writeFileSync(join(dir, `rollout-2026-12-01T10-00-00-000Z-${id}.jsonl`), [
      { timestamp: at, type: 'session_meta', payload: { id, timestamp: at, cwd: work, originator: 'codex_cli_rs', cli_version: '0.177.1' } },
      { timestamp: at, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Add a rate limits page.' }] } },
      { timestamp: at, type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'I added the page under Guides.' }] } },
    ].map((l) => JSON.stringify(l)).join('\n') + '\n')
    stage()
    const s = session(['resume', id])
    await s.until('the earlier words', () => s.text().includes('I added the page under Guides.') && s.read().screen === 'ready')
    s.child.kill()
  }, 20000)
})

describe('the hook command as Windows writes it', () => {
  const { hookProgram } = require(join(STAGE_DIR, 'fake-guide-codex.js')) as { hookProgram: (command: string) => string[] | null }
  it('runs the forwarder beside the wrapper, by node and no shell', () => {
    expect(hookProgram('C:\\guide\\r\\scripts\\ccc-codex-hook.cmd')).toEqual(['C:\\guide\\r\\scripts\\ccc-codex-hook.js'])
    expect(hookProgram("& 'C:\\guide with space\\scripts\\ccc-codex-hook.cmd'")).toEqual(['C:\\guide with space\\scripts\\ccc-codex-hook.js'])
    expect(hookProgram("node '/home/u/scripts/ccc-codex-hook.js'")).toEqual(['/home/u/scripts/ccc-codex-hook.js'])
    expect(hookProgram('rm -rf /')).toBeNull()
    expect(hookProgram('C:\\x\\other.cmd')).toBeNull()
  })
})

// A picture can be taken between two writes of a stand-in. One that takes the
// bottom lines away and writes them again must do both in a single write.
describe('a redraw is one write, in both stand-ins', () => {
  const ERASE = '\x1b[J'

  async function writesOf(script: string[]): Promise<string[]> {
    const log = join(root, `writes-${children.length}.log`)
    const preload = join(root, `writes-${children.length}.js`)
    writeFileSync(preload, `const fs=require('fs');const w=process.stdout.write.bind(process.stdout);process.stdout.write=(s,...a)=>{fs.appendFileSync(${JSON.stringify(log)},JSON.stringify(String(s))+'\\n');return w(s,...a)}`)
    const child = spawn(process.execPath, ['-r', preload, ...script], { cwd: work, env: env() })
    children.push(child)
    let out = ''
    child.stdout.on('data', (d) => { out += String(d) })
    const until = async (want: string) => {
      const t0 = Date.now()
      while (!out.includes(want)) {
        if (Date.now() - t0 > 8000) throw new Error(`waited for ${want}`)
        await new Promise((r) => setTimeout(r, 40))
      }
    }
    await until(ERASE.slice(0, 1))
    child.stdin.write('run the tests\r')
    await until('esc to interrupt')
    await new Promise((r) => setTimeout(r, 1200))
    child.kill()
    // Whole lines only: the stand-in was just ended, maybe part way through one.
    return readFileSync(log, 'utf8').split('\n').slice(0, -1).filter(Boolean).map((l) => JSON.parse(l) as string)
  }

  const holds = (writes: string[]) => {
    expect(writes.filter((w) => w.includes(ERASE)).length).toBeGreaterThan(2)
    expect(writes.filter((w) => w.endsWith(ERASE))).toEqual([])
  }

  it('the Codex stand-in', async () => {
    stage()
    holds(await writesOf([join(bin, 'fake-codex.js'), '-m', 'gpt-5.5']))
  })

  it('the Claude Code stand-in, reached through the README one', async () => {
    stage()
    holds(await writesOf([join(bin, 'fake-claude.js')]))
  })
})
