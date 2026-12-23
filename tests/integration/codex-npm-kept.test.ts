// [CI] #876: with the REAL Codex from npm on Windows, a Codex session started
// by the app's own launch runs through the session helper's holder, a tool of
// the app answers it through the holder's relay, nothing goes to the loopback
// route, and the update's rule keeps the tab. The launch is the builder's
// (providers/codex/spawn.ts), the holder the built helper's, the manager and
// the tool host the app's; only the model is a stand-in on a loopback port
// (codex-tool-stand-in.ts): no sign-in, no key, no request off the runner.
//
// HOST QUARANTINE: this suite starts the REAL Codex CLI and the session helper,
// listens on the app's tool port and makes temp folders. It runs only in CI's
// `codex-conformance` job on Windows, which installs Codex from npm, builds the
// helper and sets CCC_CODEX_NPM_KEPT_BIN and CCC_CODEX_NPM_KEPT_HELPER. [CI]
// [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Terminal } from '@xterm/headless'

const logged = vi.hoisted(() => [] as string[])
const tmp = vi.hoisted(() => ({ dir: '' }))
vi.mock('../../src/main/debug-logger', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/main/debug-logger')>()),
  logInfo: (m: string) => { logged.push(m) },
  logWarn: (m: string) => { logged.push(m) },
  logError: (m: string) => { logged.push(m) },
}))
vi.mock('../../src/main/ipc/setup-handlers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/main/ipc/setup-handlers')>()),
  getResourcesDirectory: () => tmp.dir,
  getDataDirectory: () => tmp.dir,
}))
vi.mock('../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/main/config-manager')>()),
  readConfig: () => ({ codexEnabled: true, codexAnswered: true }),
  readConfigChecked: () => ({ value: { codexEnabled: true, codexAnswered: true }, outcome: 'ok' }),
  saveConfig: () => {},
  getConfigDir: () => tmp.dir,
}))
vi.mock('../../src/main/vision-manager', () => ({
  startGlobalVision: vi.fn(),
  stopGlobalVision: vi.fn(),
  isGlobalVisionRunning: () => false,
  getGlobalVisionConfig: vi.fn(),
  cleanupLegacyVisionMarkers: vi.fn(),
  getGlobalManager: () => null,
  launchBrowser: vi.fn(),
}))

import { CodexProvider } from '../../src/main/providers/codex'
import * as toolHost from '../../src/main/conductor-mcp-server'
import { SessionHelperManager, setSessionHelper, spawnAgentPty } from '../../src/main/session-helper/manager'
import { createToolStandIn, type ToolStandInEvent } from './codex-tool-stand-in'
import { NO_GIT_ASK } from './codex-conformance-lib'
import { flatBuild } from '../helpers/flat-launch'
import { mcpTestPorts, startOnNextPort } from '../unit/main/mcp-test-port'

const BIN = process.env.CCC_CODEX_NPM_KEPT_BIN ?? ''
const HELPER = process.env.CCC_CODEX_NPM_KEPT_HELPER ?? ''
const VERSION = process.env.CCC_CODEX_NPM_KEPT_VERSION ?? ''
const LIVE = process.platform === 'win32' && BIN.length > 0 && HELPER.length > 0

const nextPort = mcpTestPorts('codex-npm-kept')
const SID = 'abcdef0123456789abcdef76'
const RUN = 'kept-tool-1'
const INBOX_EMPTY = 'No canvas decision of this session is waiting for you.'

const until = async (ok: () => boolean, what: () => string, ms: number): Promise<void> => {
  const end = Date.now() + ms
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what()}`)
    await new Promise((r) => setTimeout(r, 200))
  }
}

describe.skipIf(!LIVE)('the real Codex from npm, held by the session helper (Windows)', () => {
  const events: ToolStandInEvent[] = []
  const stand = createToolStandIn({ [RUN]: { tool: 'canvas_inbox', args: {}, reply: 'p11 done' } }, (e) => { events.push(e) })
  const term = new Terminal({ cols: 120, rows: 40, allowProposedApi: true, scrollback: 0 })
  const screen = () => Array.from({ length: term.rows }, (_, i) => term.buffer.active.getLine(term.buffer.active.viewportY + i)?.translateToString(true) ?? '').filter((l) => l.trim() !== '').join('\n')
  let base = ''
  let manager: SessionHelperManager | null = null

  beforeAll(async () => {
    base = fs.realpathSync.native(fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'kept-')))
    tmp.dir = path.join(base, 'resources')
    for (const d of ['resources', 'home', 'codex', 'work', 'appdata', 'localappdata', 'tmp', 'helper']) fs.mkdirSync(path.join(base, d), { recursive: true })
    const port = await stand.listen()
    fs.writeFileSync(path.join(base, 'codex', 'config.toml'), [
      'model = "gpt-5.5"', 'model_provider = "p11probe"', 'check_for_update_on_startup = false', '',
      '[model_providers.p11probe]', 'name = "p11 probe"', `base_url = "http://127.0.0.1:${port}/v1"`, 'env_key = "P11_PROBE_KEY"',
      'wire_api = "responses"', 'request_max_retries = 0', 'stream_max_retries = 0', '',
      `[projects.'${path.join(base, 'work')}']`, 'trust_level = "trusted"', '',
    ].join('\n'))
    await startOnNextPort(nextPort, (port) => toolHost.startConductorMcpServer(port))
  }, 60_000)

  afterAll(async () => {
    setSessionHelper(null)
    await manager?.shutdown()
    toolHost.stopConductorMcpServer()
    await stand.close()
    term.dispose()
    // Only the folder this file made; a program still ending may hold a file for a moment.
    if (/^kept-/.test(path.basename(base))) fs.rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 })
  }, 60_000)

  it('starts through the holder as node with the package\'s entry, answers a tool of the app through the relay, and is kept at an update', async () => {
    const keep = ['PATH', 'PATHEXT', 'SystemRoot', 'windir', 'ComSpec', 'SystemDrive', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramData', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS', 'USERNAME', 'USERDOMAIN', 'COMPUTERNAME']
    const env: Record<string, string> = {}
    for (const name of keep) {
      const value = Object.entries(process.env).find(([k]) => k.toUpperCase() === name.toUpperCase())?.[1]
      if (value) env[name] = value
    }
    const at = (d: string) => path.join(base, d)
    Object.assign(env, { HOME: at('home'), USERPROFILE: at('home'), APPDATA: at('appdata'), LOCALAPPDATA: at('localappdata'), CODEX_HOME: at('codex'), TEMP: at('tmp'), TMP: at('tmp'), P11_PROBE_KEY: 'p11-probe-placeholder-not-a-key', ...NO_GIT_ASK })

    const built = flatBuild(new CodexProvider(), {
      sessionId: SID,
      cwd: at('work'),
      realmLaunch: { executable: BIN, env, sessionsDir: path.join(at('codex'), 'sessions') },
      codexOptions: { model: 'gpt-5.5', permissionsPreset: 'unrestricted' },
      codexSandbox: { windows: true, version: VERSION || null },
      askPrompt: `p11 probe ${RUN}: list the canvas decisions.`,
    } as never)
    // The package's own program, never a cmd.exe line.
    expect(path.basename(built.cmd).toLowerCase()).toBe('node.exe')
    expect(built.args[0]).toBe(path.join(path.dirname(BIN), 'node_modules', '@openai', 'codex', 'bin', 'codex.js'))
    expect(built.commandLine).toBeUndefined()

    manager = new SessionHelperManager({
      root: at('helper'),
      bundled: path.resolve(HELPER),
      log: (m) => { logged.push(m) },
      conptySource: () => null,
      takeOver: { codex: true },
      // As app-wiring.ts gives them.
      tools: {
        codex: {
          serve: (id, link, opts) => (opts ? toolHost.serveToolStream(id, link, opts) : toolHost.serveToolStream(id, link)),
          serving: () => toolHost.getConductorMcpPort() > 0,
          relayLaunch: (id, launch, relay) => new CodexProvider().heldToolLaunch(id, launch, relay),
        },
      },
    })
    await manager.start({ atStartup: true, plain: false, agents: true })
    await until(() => manager!.serviceState().state === 'ready', () => `the helper to be ready:\n${logged.join('\n')}`, 120_000)
    setSessionHelper(manager)

    const child = spawnAgentPty({ sessionId: SID, kind: 'codex' }, built.cmd, built.args, { name: 'xterm-256color', cols: 120, rows: 40, cwd: at('work'), env: built.env, useConpty: true })
    child.onData((d) => { term.write(d) })
    term.onData((d) => { child.write(d) })
    const told = () => `the model to get the tool's answer; events ${JSON.stringify(events)}\nscreen:\n${screen()}\nlog:\n${logged.join('\n')}`
    await until(() => events.some((e) => e.run === RUN && (e.step === 'answer' || e.step === 'no-tool')), told, 180_000)

    const answered = events.find((e) => e.run === RUN && e.step === 'answer')
    expect(answered?.output ?? told()).toContain(INBOX_EMPTY)
    expect(logged).toContain(`[session-helper] ${SID}: its Conductor tools go through its holder`)
    expect(logged.some((l) => l.includes(`New tool stream (source=codex, sid=${SID})`))).toBe(true)
    expect(logged.filter((l) => l.includes('loopback route'))).toEqual([])
    await until(() => manager!.tabsKeptThroughUpdate(new Set([SID])).has(SID), () => `the update's count to name the tab:\n${logged.join('\n')}`, 30_000)
  }, 420_000)
})
