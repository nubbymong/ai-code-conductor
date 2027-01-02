// What each start of an account on this computer asks of the composition of its home, and what it does with the answer
// and with a refusal: a Claude Code tab, a terminal tab and a sign-in tab, a headless run, a cloud agent, an Insights
// run, the sign-in check, the sign-out and the setup token run. Record: tests/fixtures/account-home-record/callers.json.
//
// The composition is answered by the test here (a made-up environment, or a refusal in the words the composition has):
// what it puts in an environment is account-home-record.test.ts's record. No program runs and no link is made.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { matchesRecord, placedBy } from '../../helpers/account-home-record'

type Env = Record<string, string>
const h = vi.hoisted(() => ({
  resources: '',
  installPath: '',
  /** What the composition is asked in the step running, and what it answered. */
  asked: [] as Array<{ env: Record<string, string>; home: string; context: unknown; platform: unknown; answered?: Record<string, string> }>,
  refuse: null as string | null,
  verdict: { status: 'clean' } as { status: string; keys?: string[] },
  gated: [] as string[],
  refreshed: [] as string[],
  spawned: [] as Array<Record<string, string>>,
  /** The environment a start was itself given, where the step gives one. */
  own: undefined as Record<string, string> | undefined,
}))

/** The composition, answered by the test for a start that has a home; with none, today's own answer. */
function answered(real: (...a: unknown[]) => Record<string, string>) {
  return (env: Record<string, string>, home: string | null, context?: unknown, platform?: unknown): Record<string, string> => {
    if (!home) return real(env, home, context)
    const entry = { env, home, context, platform } as (typeof h.asked)[number]
    h.asked.push(entry)
    if (h.refuse !== null) throw new Error(h.refuse)
    entry.answered = { PATH: 'made-up-bin', COMPOSED: 'made-up', USERPROFILE: home }
    return { ...entry.answered }
  }
}

vi.mock('../../../src/main/account-profiles', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/account-profiles')>()
  return {
    ...real,
    setupProfileLinks: (id: string) => { h.refreshed.push(id) },
    syncPrimaryCredentialsWithGlobal: () => {},
  }
})
vi.mock('../../../src/main/providers/claude/account-home', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/providers/claude/account-home')>()
  return { ...real, withProfileHome: answered(real.withProfileHome as never) }
})
vi.mock('../../../src/main/pty-manager', () => ({ resolveClaudeForPty: () => ({ cmd: 'claude' }) }))
vi.mock('../../../src/main/managed-launch-diagnostics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/managed-launch-diagnostics')>()),
  peekGateVerdict: () => undefined,
  gateManagedLaunch: async (dir: string) => { h.gated.push(dir); return h.verdict },
  recordManagedLaunchPreflight: () => null,
}))
vi.mock('../../../src/main/login-shell', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/login-shell')>()),
  withLoginShellFolders: (env: Record<string, string>) => Object.assign(env, { MADE_UP_LOGIN_FOLDERS: 'added' }),
}))
vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => os.tmpdir(), getAppPath: () => process.cwd(), getVersion: () => '0.0.0-test', on: () => {}, quit: () => {} },
  ipcMain: { handle: () => {}, on: () => {} },
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => [] }),
  nativeTheme: { shouldUseDarkColors: false, on: () => {} },
}))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.resources, getDataDirectory: () => h.resources, registerSetupHandlers: () => {} }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {}, logDebug: () => {} }))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: () => null,
  readConfigChecked: () => ({ value: null, outcome: 'absent' }),
  writeConfig: () => true,
  ensureConfigDir: () => {},
  getConfigDir: () => path.join(h.resources, 'CONFIG'),
}))
vi.mock('../../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => null, providerProbeRefusal: () => null }))
vi.mock('../../../src/main/quit-hold', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../src/main/quit-hold')>()), quitHold: () => null }))
vi.mock('../../../src/main/claude-cli-probe', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/claude-cli-probe')>()),
  recentClaudeOnWindows: () => 'C:\\Tools\\claude.cmd',
  claudeProgramOffWindows: async () => '/opt/test/bin/claude',
}))
vi.mock('../../../src/main/providers/claude/launch-walk', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/providers/claude/launch-walk')>()),
  claudeLaunchWalkPending: () => false, awaitClaudeLaunchWalk: async () => {},
}))
vi.mock('../../../src/main/providers/claude/spawn', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/providers/claude/spawn')>()),
  resolveClaudeBinary: () => ({ cmd: '/opt/test/bin/claude', args: [] }),
}))
vi.mock('../../../src/main/update-watcher', () => ({ getInstallPath: () => h.installPath, getProjectRootPath: () => '' }))
vi.mock('../../../src/main/legacy-version-manager', () => ({
  resolveVersionBinary: () => null, isVersionInstalled: () => false, installVersion: async () => ({ ok: false, error: 'mock' }), legacyCliPin: () => undefined,
}))
vi.mock('node:child_process', async (importOriginal) => {
  const spawn = (_file: string, _args: unknown, opts: { env: Record<string, string> }) => {
    h.spawned.push({ ...opts.env })
    const on: Record<string, (v?: unknown) => void> = {}
    setTimeout(() => { on.exit?.(0); on.close?.(0) }, 0)
    return {
      pid: 4242, stdin: { write: () => {}, end: () => {}, on: () => {} }, stdout: { on: () => {} }, stderr: { on: () => {} },
      on: (event: string, cb: (v?: unknown) => void) => { on[event] = cb }, kill: () => {},
    }
  }
  const execFile = (...a: unknown[]) => { (a[a.length - 1] as (e: Error) => void)(new Error('no program runs in this test')) }
  const none = (): never => { throw new Error('no program runs in this test') }
  return { ...(await importOriginal<typeof import('node:child_process')>()), spawn, execFile, execFileSync: none, spawnSync: none }
})
vi.mock('node-pty', () => ({
  spawn: (_file: string, _args: unknown, opts: { env: Record<string, string> }) => {
    h.spawned.push({ ...opts.env })
    return { pid: 4343, onData: () => {}, onExit: (cb: (e: { exitCode: number }) => void) => { setTimeout(() => cb({ exitCode: 0 }), 0) }, write: () => {}, kill: () => {} }
  },
}))

const profiles = await import('../../../src/main/account-profiles')
const { composeProviders } = await import('../../../src/main/providers/compose')
const { accountHomeEnv, prepareTerminalTab } = await import('../../../src/main/start-preparation')
const { spawnClaudeHeadless } = await import('../../../src/main/claude-headless')
const { initCloudAgentManager, dispatchAgent, _resetCloudAgentLatchForTest } = await import('../../../src/main/cloud-agent-manager')
const { runInsights, getCatalogue } = await import('../../../src/main/insights-runner')
const { readClaudeCliAuth, logoutClaudeCli } = await import('../../../src/main/account-web/claude-cli-auth')
const { prepareSetupToken } = await import('../../../src/main/providers/claude/setup-token-run')
const { MANAGED_LAUNCH_REFUSAL } = await import('../../../src/main/launch-refusal')

const PRIMARY = 'profile-made-up-0'
const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!
const on = (platform: NodeJS.Platform): void => { Object.defineProperty(process, 'platform', { ...realPlatform, value: platform }) }

/** The refusals the composition makes, in its words. */
const REFUSALS: Record<string, string> = {
  project: `${MANAGED_LAUNCH_REFUSAL}: the project's own settings could redirect this account -- settings.json: apiKeyHelper. Remove those keys from .claude/settings.json or settings.local.json in that directory (the app never edits them), then start the session again.`,
  mac: `${MANAGED_LAUNCH_REFUSAL}: ${profiles.MAC_NON_PRIMARY_REFUSAL}`,
  folders: `${MANAGED_LAUNCH_REFUSAL}: The app is still checking that this account's sign-in folders are readable by you alone. Try again in a moment.`,
  hardening: `${MANAGED_LAUNCH_REFUSAL}: the launch environment could not be hardened (made up)`,
}

let root = ''
let home = ''
let project = ''
beforeAll(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'account-home-callers-')))
  h.resources = path.join(root, 'resources')
  h.installPath = path.join(root, 'install')
  project = path.join(root, 'project')
  const accounts = path.join(h.resources, 'account-profiles')
  home = path.join(accounts, PRIMARY)
  for (const dir of [path.join(home, '.claude'), h.installPath, project, path.join(root, 'shared')]) fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(accounts, 'profiles.json'), JSON.stringify({ profiles: [{ id: PRIMARY, name: 'Made up', accountEmail: 'made-up@example.invalid', createdAt: 0, isPrimary: true }] }))
  profiles._setRootsForTest({ resourcesDir: h.resources, sharedRoot: path.join(root, 'shared') })
  composeProviders()
  initCloudAgentManager(() => null)
})
afterAll(() => {
  Object.defineProperty(process, 'platform', realPlatform)
  profiles._setRootsForTest(null)
  if (path.basename(root).startsWith('account-home-callers-') && path.dirname(root) === fs.realpathSync.native(os.tmpdir())) fs.rmSync(root, { recursive: true, force: true })
})

/** Whose variables a start hands the composition. */
function whose(env: Env): string {
  if (env === (process.env as unknown)) return 'process.env itself'
  if (h.own && env === h.own) return 'the start\'s own'
  const keys = Object.keys(process.env)
  const copy = keys.length === Object.keys(env).length && keys.every((k) => env[k] === process.env[k])
  return copy ? 'a copy of process.env' : 'another set'
}

/** What `used` does to what the composition answered. */
function changes(from: Env | undefined, used: Env): unknown {
  if (!from) return 'the composition answered nothing'
  return {
    added: Object.fromEntries(Object.keys(used).filter((k) => !(k in from)).map((k) => [k, used[k]])),
    removed: Object.keys(from).filter((k) => !(k in used)),
    changed: Object.fromEntries(Object.keys(from).filter((k) => k in used && used[k] !== from[k]).map((k) => [k, used[k]])),
  }
}

type Step = () => Promise<{ outcome: unknown; used?: Env }>

/** One start on `platform`: what was asked of the composition, what was done with it and what came of it. */
async function started(platform: NodeJS.Platform, refusal: string | null, step: Step): Promise<unknown> {
  h.asked.length = 0; h.gated.length = 0; h.refreshed.length = 0; h.spawned.length = 0; h.own = undefined
  h.refuse = refusal === null ? null : REFUSALS[refusal]
  h.verdict = refusal === 'project' ? { status: 'refused', keys: ['settings.json: apiKeyHelper'] } : { status: 'clean' }
  on(platform)
  let outcome: unknown
  let used: Env | undefined
  try {
    ({ outcome, used } = await step())
  } catch (err) {
    outcome = { threw: (err as Error).message }
  } finally {
    Object.defineProperty(process, 'platform', realPlatform)
  }
  used ??= h.spawned[0]
  const first = h.asked[0]
  return {
    asked: h.asked.map((a) => ({ home: a.home, context: a.context, platform: a.platform, env: whose(a.env) })),
    gated: [...h.gated],
    refreshed: [...h.refreshed],
    spawned: h.spawned.length,
    ...(used && first ? { used: changes(first.answered, used) } : {}),
    outcome,
  }
}

const CLEAN = { status: 'clean' as const }
const tabStart = (account: string | undefined, options: Record<string, unknown> | undefined): Step => async () => {
  const own: Env = { PATH: 'made-up-bin', MADE_UP: 'tab' }
  h.own = own
  const made = accountHomeEnv({ sessionId: 's-made-up', account, env: own, options: options as never, cwd: project })
  return { outcome: { home: made.home, sameEnvironment: made.env === own }, used: made.env }
}
const terminalTab = (signInProvider: 'claude' | null): Step => async () => {
  const made = prepareTerminalTab({
    sessionId: 's-made-up', resolvedCwd: project, signInProvider,
    options: { shellOnly: true, profileId: PRIMARY, projectGate: h.verdict as never, projectGateDirs: [project] },
  }, { accountSetUpHere: () => true })
  if (made.kind !== 'ready') return { outcome: made.kind }
  return { outcome: { home: made.home, account: made.account }, used: made.shell.env }
}
const headless: Step = async () => {
  const r = await spawnClaudeHeadless(['-p', 'made-up'], 5000, undefined, home)
  return { outcome: r }
}
const cloudAgent: Step = async () => {
  _resetCloudAgentLatchForTest()
  const answer = await dispatchAgent({ name: 'A', description: 'made up', projectPath: project, profileId: PRIMARY })
  return { outcome: 'rejected' in (answer as object) ? answer : { agent: true } }
}
const insights: Step = async () => {
  const id = await runInsights(() => null, { profileId: PRIMARY })
  const run = getCatalogue().runs.find((r) => r.id === id)
  return { outcome: { status: run?.status, error: run?.error } }
}
const signInCheck: Step = async () => {
  let env: Env | undefined
  const got = await readClaudeCliAuth(PRIMARY, { cwd: project, run: async (_args, e) => { env = e; return { exitCode: 0, stdout: '{"loggedIn":false}', timedOut: false } } })
  return { outcome: got, used: env }
}
const signOut: Step = async () => {
  const envs: Env[] = []
  const got = await logoutClaudeCli(PRIMARY, { acknowledgeComputerSignIn: true, runner: { cwd: project, run: async (_args, e) => { envs.push(e); return { exitCode: 0, stdout: '{"loggedIn":false}', timedOut: false } } } })
  return { outcome: got, used: envs[0] }
}
const setupToken: Step = async () => {
  const made = await prepareSetupToken(PRIMARY, ['setup-token'])
  if ('refused' in made) return { outcome: made }
  made.release()
  return { outcome: { file: made.file, args: made.args, cwd: made.cwd }, used: made.env }
}

const STARTS: ReadonlyArray<readonly [string, Step, readonly NodeJS.Platform[]]> = [
  ['a Claude Code tab', async () => tabStart(PRIMARY, { projectGate: h.verdict, projectGateDirs: [project] })(), ['linux']],
  ['a terminal tab', terminalTab(null), ['linux']],
  ['a sign-in tab', terminalTab('claude'), ['linux']],
  ['a headless run', headless, ['linux']],
  ['a cloud agent', cloudAgent, ['linux']],
  ['an Insights run', insights, ['linux']],
  ['the sign-in check', signInCheck, ['linux', 'darwin']],
  ['the sign-out', signOut, ['linux', 'darwin']],
  ['the setup token run', setupToken, ['linux', 'darwin']],
]

describe('what each start of an account asks of its home, and what it does with the answer', () => {
  it('is what the record says, for a composed environment and for each refusal', async () => {
    const got: Record<string, unknown> = {}
    for (const [name, step, platforms] of STARTS) {
      for (const platform of platforms) {
        for (const refusal of [null, ...Object.keys(REFUSALS)]) {
          got[`${name} on ${platform}, ${refusal ?? 'composed'}`] = await started(platform, refusal, step)
        }
      }
    }
    got['a tab with no account'] = await started('linux', null, async () => tabStart(undefined, { projectGate: CLEAN, projectGateDirs: [project] })())
    got['a tab whose start carries no verdict'] = await started('linux', null, tabStart(PRIMARY, undefined))
    got['a headless run with no home'] = await started('linux', null, async () => {
      const r = await spawnClaudeHeadless(['--version'], 5000)
      return { outcome: r }
    })
    const place = placedBy([[root, '<root>'], [process.cwd(), '<cwd>']])
    matchesRecord('callers', place(got))
    expect(Object.keys(got).length).toBe(STARTS.reduce((n, [, , platforms]) => n + platforms.length * 5, 3))
  })
})
