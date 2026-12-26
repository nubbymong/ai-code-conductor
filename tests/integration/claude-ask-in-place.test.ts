// HOST QUARANTINE: starts the REAL Claude Code CLI against a loopback model stand-in. [CI] only -- never run on the owner's machine.
//
// 2.1.3-beta.45: Ask Conductor's answer in place, by the real Claude Code. The
// app's own question runner (ask-conductor/answer.ts) over its own Claude Code
// review operations (purpose `analysis`), with a stand-in model on a loopback
// port that writes down what it was sent. No sign-in, a made-up key, no request
// off the runner, and fresh folders of the case's own.
//
// What it holds: the question and the guide text picked for it arrive; no tool
// is offered to the model; no project or user instruction file goes along; the
// answer comes back; and no file the run left holds the question or the answer.
//
// [CI] It runs in CI's `claude-conformance` job (CCC_CLAUDE_CONFORMANCE_BIN);
// elsewhere every case is skipped. CCC_CLAUDE_CONFORMANCE_PROVE_RED=1 asks for
// an answer no CLI can give, so the job goes red once.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {}, logDebug: () => {} }))

import { createAskAnswers } from '../../src/main/ask-conductor/answer'
import { createClaudeReviewOperations } from '../../src/main/providers/claude/review'
import { cliCommandLine, codexShellEnv, runCodexCli, defaultCodexRunDeps, flushPendingCodexKills } from '../../src/main/providers/codex/cli-runner'
import { askMaterial } from '../../src/shared/ask-material'
import { createMessagesStandIn } from './claude-messages-stand-in'
import { QUESTION, textsOf, filesHolding } from './ask-in-place-lib'

const BIN = process.env.CCC_CLAUDE_CONFORMANCE_BIN ?? ''
const LIVE = BIN.length > 0
const PROVE_RED = process.env.CCC_CLAUDE_CONFORMANCE_PROVE_RED === '1'
const CASE_MS = 180_000

const ANSWER = 'STAND-IN ANSWER 5d1c'
const USER_LINE = 'QA-USER-INSTRUCTION-77a1'
const PROJECT_LINE = 'QA-PROJECT-INSTRUCTION-3be9'

describe.skipIf(!LIVE)('a question answered in place, by the real Claude Code', () => {
  const requests: Array<{ route: string; body: Record<string, unknown> }> = []
  const standIn = createMessagesStandIn({ slowMs: 0, plain: ANSWER, onRequest: (route, body) => { requests.push({ route, body }) } })
  let base = ''
  let port = 0
  const dir = (name: string) => path.join(base, name)

  beforeAll(async () => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-claude-'))
    for (const name of ['claude', 'home', path.join('home', '.claude'), 'appdata', 'localappdata', 'temp', 'runs']) fs.mkdirSync(dir(name), { recursive: true })
    // The user's instruction files, where Claude Code reads them, and a
    // project's, above the folder each run is made in.
    fs.writeFileSync(path.join(dir('claude'), 'CLAUDE.md'), `${USER_LINE}\n`)
    fs.writeFileSync(path.join(dir('home'), '.claude', 'CLAUDE.md'), `${USER_LINE}\n`)
    fs.writeFileSync(path.join(dir('runs'), 'CLAUDE.md'), `${PROJECT_LINE}\n`)
    port = await new Promise<number>((resolve) => { standIn.server.listen(0, '127.0.0.1', () => resolve((standIn.server.address() as { port: number }).port)) })
  })
  afterAll(async () => {
    standIn.server.closeAllConnections()
    standIn.server.close()
    flushPendingCodexKills()
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  })

  /** The launch's environment: what the CLI needs to start, folders of this
   *  case's own, the stand-in's address and a made-up key, and no way off the
   *  runner. */
  function env(): Record<string, string> {
    const kept = Object.fromEntries(['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'windir', 'ComSpec', 'PATHEXT', 'LANG', 'LC_ALL'].flatMap((k) => (process.env[k] ? [[k, process.env[k]!]] : [])))
    return {
      ...kept,
      HOME: dir('home'), USERPROFILE: dir('home'), APPDATA: dir('appdata'), LOCALAPPDATA: dir('localappdata'), TEMP: dir('temp'), TMP: dir('temp'), TMPDIR: dir('temp'),
      CLAUDE_CONFIG_DIR: dir('claude'), ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ANTHROPIC_API_KEY: 'sk-ant-qa-ask-placeholder-not-a-key-000000',
      DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      HTTP_PROXY: 'http://127.0.0.1:9', HTTPS_PROXY: 'http://127.0.0.1:9', NO_PROXY: '127.0.0.1,localhost',
    }
  }

  it('sends the question and its guide text, offers no tool, takes no instruction file, keeps nothing and gives the answer back', async () => {
    const review = createClaudeReviewOperations({
      platform: process.platform,
      profileOf: async () => 'profile-abc123-0a1b2c',
      holdProfile: async () => () => {},
      recordPreflight: () => {},
      transportEnv: async () => ({}),
      commandLine: (e, a, p, s) => cliCommandLine(e, a, p, s, 'Claude Code'),
      shellEnv: codexShellEnv,
      run: (cmd, opts) => runCodexCli(cmd, opts, defaultCodexRunDeps()),
    })
    let released!: () => void
    const done = new Promise<void>((resolve) => { released = resolve })
    const ask = createAskAnswers({
      assistant: () => 'claude',
      assistantsOn: () => ['Claude Code'],
      review: () => review,
      accounts: () => ({ prepareLaunch: async () => ({ ok: true, lease: { release: () => released() }, binding: { authRealmId: 'realm-qa' }, executable: BIN, env: env() }) as never }),
      version: '9.8.7',
      system: 'Test',
      tmp: dir('runs'),
      timeoutMs: CASE_MS - 30_000,
    })
    const out = await ask.answer(QUESTION)
    expect(out, `the run: ${JSON.stringify(out)}`).toEqual({ ok: true, answer: PROVE_RED ? 'an answer no CLI can give' : ANSWER })
    await done

    const turns = requests.filter((r) => r.route === '/v1/messages')
    expect(turns.length, 'no request reached the model').toBeGreaterThan(0)
    const said = turns.map((t) => textsOf(t.body)).join('\n')
    expect(said).toContain(QUESTION)
    expect(said).toContain(askMaterial(QUESTION)!)
    for (const t of turns) expect(t.body.tools ?? [], 'a tool was offered to the model').toEqual([])
    const everything = JSON.stringify(requests)
    expect(everything).not.toContain(USER_LINE)
    expect(everything).not.toContain(PROJECT_LINE)
    expect(filesHolding(base, [QUESTION, ANSWER]), 'a file holds the question or the answer').toEqual([])
    await vi.waitFor(() => expect(fs.readdirSync(dir('runs'))).toEqual(['CLAUDE.md']), { timeout: 15_000 })
  }, CASE_MS)
})

describe.skipIf(LIVE)('a question answered in place, by the real Claude Code', () => {
  it('runs only in the claude-conformance job', () => { expect(BIN).toBe('') })
})
