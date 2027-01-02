/**
 * What main does with a start request, through the REAL pty:spawn handler, PTY
 * manager and provider packages: for every request the window sends
 * (tests/fixtures/start-options/window-requests.txt) and for broken ones, what
 * the door answers or refuses with its words, what main logs, and what the
 * package's local launch or remote launch is handed. Also the saved switch for
 * conversation logs, as main reads it from a config of every shape.
 *
 * The record is tests/fixtures/start-options/main-door.txt and
 * logging-switch.txt, compared byte for byte, a case a line. A change that is
 * meant to change what main does takes the record again with
 * CCC_WRITE_RECORD=1, and the difference is read. Every name, folder and id
 * here is made up.
 *
 * Nothing starts: each launch is stopped where it is handed its request (the
 * local launch group, the preparation of a terminal tab, and for a machine the
 * package's remote launch, reached through the app's own remoteLaunchOf).
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

type Rec = Record<string, unknown>

const h = vi.hoisted(() => ({
  log: [] as string[],
  launch: [] as unknown[],
  root: '',
  /** A launch stops here: the request has reached it. */
  STOP: 'recorded at the launch',
  /** The one saved config the requests name, as the app saves it: a tab on the made-up machine binds to it. */
  configs: [{ id: 'cfg-1', label: 'api-server', sessionType: 'ssh', multiSpawn: true, sshConfig: { host: 'host.example', port: 22, username: 'dev', remotePath: '~/proj' } }],
}))

// The machine is stood in as Windows, as the other start records are, so one record holds everywhere.
vi.mock('os', async (importOriginal) => {
  const real = await importOriginal<typeof import('os')>()
  const platform = (): NodeJS.Platform => 'win32'
  return { ...real, platform, default: { ...real, platform } }
})
vi.mock('../../../src/main/ask-conductor/ask-mod', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/ask-conductor/ask-mod')>()),
  askModAhead: vi.fn(async () => null),
  askModForLaunch: vi.fn(() => null),
}))
const handlers = vi.hoisted(() => new Map<string, (...a: unknown[]) => unknown>())
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) }, on: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) } },
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => [] }),
  app: { getPath: () => os.tmpdir(), getAppPath: () => process.cwd(), getVersion: () => '0.0.0-test', on: () => {}, quit: () => {} },
  nativeTheme: { shouldUseDarkColors: false, on: () => {} },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
}))
vi.mock('node-pty', () => ({
  spawn: () => { throw new Error('a start reached a terminal this record does not stop') },
}))
// A terminal tab (no assistant of the app's): stopped where the manager prepares it, with the options it is handed.
vi.mock('../../../src/main/start-preparation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/start-preparation')>()),
  prepareTerminalTab: (ask: { options?: unknown }) => { h.launch.push({ at: 'terminal tab', options: ask.options }); throw new Error(h.STOP) },
}))
// This computer has no gsudo, whatever the machine the test runs on.
vi.mock('../../../src/main/gsudo-lookup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/gsudo-lookup')>()),
  recentGsudo: () => null,
  gsudoAnswerKept: () => true,
  warmGsudo: async () => {},
}))
vi.mock('../../../src/main/debug-logger', () => {
  const keep = (line: string): void => { h.log.push(line) }
  return { logInfo: keep, logWarn: keep, logError: keep, logDebug: () => {} }
})
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => path.join(h.root, 'resources'), getDataDirectory: () => path.join(h.root, 'resources'), registerSetupHandlers: () => {} }))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: (key: string) => (key === 'configs' ? h.configs : null),
  readConfigChecked: () => ({ value: null, outcome: 'missing' }),
  getConfigDir: () => path.join(h.root, 'resources'),
}))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: async () => ({ ok: true }) }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/canvas/canvas-session-link', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/canvas/canvas-session-link')>()),
  noteSessionSpawnForCanvas: () => {},
}))
vi.mock('../../../src/main/help-workspace', () => ({ ensureHelpWorkspace: () => 'C:/res/help', helpWorkspaceDir: (dir: string) => `${dir}/help` }))
vi.mock('../../../src/main/hooks', () => ({ getGateway: () => null, isExactBindSourceActive: () => true }))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/conductor-mcp-server')>()),
  getConductorMcpPort: () => 0,
}))
vi.mock('../../../src/main/script-folders', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/script-folders')>()),
  scriptFoldersPending: () => false,
  awaitScriptFolders: () => Promise.resolve(),
}))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  startProfileStepsPending: () => false,
  startProfileStepsSettled: () => Promise.resolve(),
  getPrimaryProfileId: () => null,
}))
vi.mock('../../../src/main/provider-accounts', () => ({
  getAccountsService: () => ({
    launchRefusal: () => null,
    localLaunchRefusal: () => null,
    remoteLaunchRefusal: () => null,
    prepareLaunch: async (ask: { providerAccountId?: string }) => ({
      ok: true, lease: { accountId: ask.providerAccountId ?? 'acc-work', release: () => {} }, executable: '/made-up/codex', env: {}, sessionsDir: '/made-up/sessions', home: '/made-up/home',
    }),
    carryConversation: async () => ({ ok: true, carried: 'copied' }),
    snapshot: () => ({ accounts: [] }),
  }),
}))
// Each package's local launch group stops where it is handed the request.
const stopAt = vi.hoisted(() => (at: string) => (request: { id: string; provider: { id: string }; options?: unknown; cols: number; rows: number }) => {
  h.launch.push({ at, id: request.id, provider: request.provider.id, cols: request.cols, rows: request.rows, options: request.options })
  throw new Error(h.STOP)
})
vi.mock('../../../src/main/providers/claude/local-launch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/providers/claude/local-launch')>()),
  CLAUDE_LOCAL_LAUNCH: { prepare: stopAt('claude prepare'), start: stopAt('claude start') },
}))
vi.mock('../../../src/main/providers/codex/local-launch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/providers/codex/local-launch')>()),
  CODEX_LOCAL_LAUNCH: { start: stopAt('codex start') },
}))
// A tab on another machine: the options the manager hands the helper's route, and what remoteLaunchOf hands the
// package's remote launch for them, on a made-up machine.
vi.mock('../../../src/main/remote-helper', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/remote-helper')>()
  const machine = {
    did: 'machine-1', host: 'host.example', port: 22, user: 'dev', label: 'Build box', addedAt: 0, os: 'linux', arch: 'x64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true,
    claudePath: '/home/dev/.local/bin/claude', codex: { path: '/home/dev/.local/bin/codex', version: '0.155.1' }, path: '/usr/bin', lang: 'en_GB.UTF-8',
    helper: { path: '/home/dev/.aicc/helper', version: '1', sha256: 'a'.repeat(64), folder: '/home/dev/.aicc' }, check: { at: 0, ok: true },
  }
  return {
    ...real,
    remoteHelperPty: (_win: unknown, _sid: string, options: Rec, cols: number, rows: number) => {
      const provider = (options.provider ?? 'claude') as string
      h.launch.push({ at: 'machine', cols, rows, options })
      if (options.shellOnly) throw new Error(h.STOP)
      const { tryGetProvider } = await_core
      const via = tryGetProvider(provider as never)?.remoteLaunch
      if (!via) { h.launch.push({ at: 'machine: no remote launch' }); throw new Error(h.STOP) }
      const recording = new Proxy(via, {
        get: (t, k) => (k === 'launch'
          ? (launchOptions: unknown) => { h.launch.push({ at: `${provider} remote launch`, options: launchOptions }); throw new Error(h.STOP) }
          : Reflect.get(t, k)),
      })
      real.remoteLaunchOf(recording, machine as never, { ...options, provider } as never, null, () => false, 'machine-session', cols, rows)
      throw new Error('the remote launch was not asked')
    },
  }
})

const await_core = vi.hoisted(() => ({ tryGetProvider: null as unknown as typeof import('../../../src/main/providers/core').tryGetProvider }))

const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const { composeProviders } = await import('../../../src/main/providers/compose')
const core = await import('../../../src/main/providers/core')
const { savedConfigLoggingOff } = await import('../../../src/main/pty-manager')
registerPtyHandlers(() => ({ webContents: { send: () => {} }, isDestroyed: () => false }) as never)
const spawn = handlers.get('pty:spawn')!

const FIXTURES = path.resolve(process.cwd(), 'tests/fixtures/start-options')
function held(name: string, text: string): void {
  const file = path.join(FIXTURES, name)
  if (process.env.CCC_WRITE_RECORD === '1') { fs.mkdirSync(FIXTURES, { recursive: true }); fs.writeFileSync(file, text) }
  expect(text, name).toBe(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'))
}
const show = (v: unknown): string => JSON.stringify(v, (_k, x) => (x === undefined ? '<undefined>' : typeof x === 'function' ? '<function>' : x))
/** The request as the window sent it, from its record's line. */
const revive = (line: string): [string, [string, Rec]] => {
  const at = line.indexOf('\t')
  return [line.slice(0, at), JSON.parse(line.slice(at + 1), (_k, x) => (x === '<undefined>' ? undefined : x))]
}

let platform: PropertyDescriptor | undefined
beforeAll(() => {
  platform = Object.getOwnPropertyDescriptor(process, 'platform')
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
  vi.stubEnv('SystemRoot', 'C:\\Windows')
  h.root = fs.mkdtempSync(path.join(os.tmpdir(), 'start-record-'))
  fs.mkdirSync(path.join(h.root, 'resources'), { recursive: true })
  core._resetProviderRegistryForTest()
  composeProviders()
  await_core.tryGetProvider = core.tryGetProvider
})
afterAll(() => {
  core._resetProviderRegistryForTest()
  if (platform) Object.defineProperty(process, 'platform', platform)
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

let seq = 0
/** One request through the door: the answer or refusal, the log lines, and what the launch was handed. */
async function door(sessionId: string, options: unknown): Promise<unknown> {
  h.log.length = 0
  h.launch.length = 0
  let answer: unknown
  try {
    answer = await spawn({}, sessionId, options)
  } catch (err) {
    const said = err instanceof Error ? err.message : String(err)
    answer = said.includes(h.STOP) ? 'reached the launch' : { refused: said }
  }
  const tidy = (s: string): string => s.split(h.root).join('<root>').split(os.homedir()).join('<home>')
  return { answer, log: h.log.map(tidy), launch: h.launch }
}
const nextId = (id: string): string => {
  const n = `rec${String(++seq).padStart(4, '0')}`
  return id.endsWith('-partner') ? `${n}-partner` : n
}

const LONG = 'x'.repeat(10_000)
const SSH = { host: 'host.example', port: 22, username: 'dev', remotePath: '~/proj' }
const local = (over: Rec): Rec => ({ cwd: 'C:/proj', cols: 80, rows: 24, ...over })
const far = (over: Rec): Rec => ({ cols: 80, rows: 24, ssh: SSH, ...over })
const codex = (o: Rec = {}): Rec => ({ provider: 'codex', codexOptions: { permissionsPreset: 'standard', ...o } })
/** A request with a key of its own named `__proto__`, as a message from the window can carry one. */
const withProto = (base: Rec): Rec => Object.assign(JSON.parse('{"__proto__": {"polluted": 1}}') as Rec, base)

/** Broken requests, and a few that a start takes although they say more than it needs. */
const BROKEN: Array<[string, unknown]> = [
  ['a folder that is a number', { cwd: 5 }],
  ['a Codex block that is text', local({ provider: 'codex', codexOptions: 'x' })],
  ['a Codex block that is a list', local({ provider: 'codex', codexOptions: [] })],
  ['a preset that is a number', local(codex({ permissionsPreset: 5 }))],
  ['an effort level that is a number', local({ effortLevel: 5 })],
  ['a model that is an object', local({ model: {} })],
  ['memory off that is text', local({ disableAutoMemory: 'yes' })],
  ['the logs switch that is text', local({ loggingEnabled: 'no' })],
  ['a Codex logs switch that is text', local(codex({ loggingEnabled: 'no' }))],
  ['a provider that is a number', local({ provider: 5 })],
  ['a terminal-only mark that is text', local({ shellOnly: 'yes' })],
  ['Claude Code with Codex options', local({ provider: 'claude', codexOptions: { permissionsPreset: 'standard', model: 'gpt-6-luna' } })],
  ['Claude Code with Codex options on a machine', far({ provider: 'claude', codexOptions: { permissionsPreset: 'standard', model: 'gpt-6-luna' } })],
  ['Codex with Claude Code fields', local({ ...codex(), legacyVersion: { enabled: true, version: '2.1.0' }, effortLevel: 'max', permissionMode: 'plan', extraArgs: '--verbose' })],
  ['Codex with Claude Code fields on a machine', far({ ...codex(), effortLevel: 'max', permissionMode: 'plan', extraArgs: '--verbose' })],
  ['Codex with a Claude Code block', local({ ...codex(), claudeOptions: { model: 'opus' } })],
  ['Codex with a Claude Code block on a machine', far({ ...codex(), claudeOptions: { model: 'opus' } })],
  ['Claude Code with a Claude Code block on a machine', far({ provider: 'claude', claudeOptions: { model: 'opus' } })],
  ['Codex without its block', local({ provider: 'codex' })],
  ['a model over its length', local({ model: LONG })],
  ['extra arguments over their length', local({ extraArgs: LONG })],
  ['a Codex model over its length', local(codex({ model: 'm'.repeat(300) }))],
  ['Codex extra arguments over their length', local(codex({ extraArgs: LONG }))],
  ['a tab name over its length', local({ configLabel: LONG })],
  ['a question over its length', local({ isAsk: true, askPrompt: LONG })],
  ['a field the app does not know', local({ sail: 'made-up' })],
  ['a field the app does not know on a machine', far({ sail: 'made-up' })],
  ['another assistant\'s window field', local({ kiteOptions: { wind: 'north' } })],
  ['a field named __proto__', withProto(local({}))],
  ['a field named constructor', local({ constructor: 'made-up' })],
  ['an assistant this version does not have', local({ provider: 'future' })],
  ['an assistant named __proto__', local({ provider: '__proto__' })],
  ['an assistant named constructor', local({ provider: 'constructor' })],
  ['an assistant named toString', local({ provider: 'toString' })],
  ['an empty assistant name', local({ provider: '' })],
  ['a terminal of an assistant this version does not have', local({ provider: 'future', shellOnly: true, providerAccountId: 'acc-work', profileId: 'profile-made-up' })],
  ['a Codex effort its model does not run', local(codex({ model: 'gpt-6-luna', reasoningEffort: 'ultra' }))],
  ['a Codex effort its model does not run on a machine', far(codex({ model: 'gpt-6-luna', reasoningEffort: 'ultra' }))],
  ['a Codex terminal with an effort its model does not run', local({ ...codex({ model: 'gpt-6-luna', reasoningEffort: 'ultra' }), shellOnly: true })],
  ['a Codex effort its model runs', local(codex({ model: 'gpt-6-luna', reasoningEffort: 'max' }))],
  ['a request that is not there', undefined],
  ['a request that is a number', 5],
]

describe('what main does with a start request', () => {
  it('is what the record holds, for the requests the window sends and for broken ones', async () => {
    const window = fs.readFileSync(path.join(FIXTURES, 'window-requests.txt'), 'utf8').split(/\r?\n/).filter(Boolean).map(revive)
    expect(window.length).toBeGreaterThan(150)
    const lines: string[] = []
    for (const [name, [sid, options]] of window) lines.push(`window: ${name}\t${show(await door(nextId(sid), options))}`)
    for (const [name, options] of BROKEN) lines.push(`${name}\t${show(await door(nextId('s-1'), options))}`)
    lines.push(`a session id that is not one\t${show(await door('../x', local({})))}`)
    held('main-door.txt', `${lines.join('\n')}\n`)
  }, 120_000)
})

describe('the saved switch for conversation logs', () => {
  const off = { loggingEnabled: false }
  const on = { loggingEnabled: true }
  /** Every shape a saved config's switch comes in, as the file holds it. */
  const SHAPES: Array<[string, unknown]> = [
    ['no options', {}],
    ['Claude Code off', { claudeOptions: off }],
    ['Claude Code on', { claudeOptions: on }],
    ['Claude Code text', { claudeOptions: { loggingEnabled: 'false' } }],
    ['Claude Code zero', { claudeOptions: { loggingEnabled: 0 } }],
    ['Claude Code unset', { claudeOptions: {} }],
    ['Claude Code null', { claudeOptions: null }],
    ['Claude Code as text', { claudeOptions: 'off' }],
    ['Claude Code as a list', { claudeOptions: [off] }],
    ['Codex off', { codexOptions: off }],
    ['Codex on', { codexOptions: on }],
    ['Codex text', { codexOptions: { loggingEnabled: 'false' } }],
    ['Codex null', { codexOptions: null }],
    ['Claude Code off, Codex on', { claudeOptions: off, codexOptions: on }],
    ['Claude Code on, Codex off', { claudeOptions: on, codexOptions: off }],
    ['a slot for Claude Code off', { harnessOptions: { claude: off } }],
    ['a slot for Codex off', { harnessOptions: { codex: off } }],
    ['a slot for an assistant this version does not have', { harnessOptions: { future: off } }],
    ['that slot beside Claude Code off', { claudeOptions: off, harnessOptions: { future: on } }],
    ['a slot that is text', { harnessOptions: 'off' }],
    ['a config of Codex with Claude Code off', { provider: 'codex', claudeOptions: off }],
    ['a config of an assistant this version does not have', { provider: 'future', claudeOptions: off, harnessOptions: { future: off } }],
    ['a switch beside the options', { loggingEnabled: false }],
  ]

  it('is read from every shape of a config as the record holds', () => {
    const lines: string[] = []
    // A session's assistant: one of the app's two, or an id no package is registered under.
    for (const provider of ['claude', 'codex', 'future'] as const) {
      for (const [name, shape] of SHAPES) {
        const config = { id: 'cfg1', label: 'api-server', ...(shape as Rec) }
        lines.push(`${provider} / ${name}\t${show(savedConfigLoggingOff([{ id: 'other' }, null, config], 'cfg1', provider as never))}`)
      }
      for (const [name, configs, id] of [
        ['no list', undefined, 'cfg1'], ['a list that is null', null, 'cfg1'], ['a list that is an object', { cfg1: { claudeOptions: off } }, 'cfg1'],
        ['a list that is text', 'cfg1', 'cfg1'], ['no such config', [{ id: 'cfg2', claudeOptions: off }], 'cfg1'], ['no id asked', [{ id: 'cfg1', claudeOptions: off }], undefined],
        ['an empty id asked', [{ id: '', claudeOptions: off }], ''], ['entries that are not configs', [null, 5, 'cfg1'], 'cfg1'],
      ] as Array<[string, unknown, string | undefined]>) {
        lines.push(`${provider} / ${name}\t${show(savedConfigLoggingOff(configs, id, provider as never))}`)
      }
    }
    held('logging-switch.txt', `${lines.join('\n')}\n`)
  })
})
