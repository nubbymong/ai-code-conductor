// What happens before a tab starts on this computer, and what its shell is
// started with, for the tabs the other two launch records do not hold: a plain
// terminal (elevated too), a sign-in tab, and for a Claude Code session the
// whole part before its start (which account it runs on, the waits, the
// refusals with their words, the variables it sets, a start ended or repeated
// while it is held). The record is
// tests/fixtures/tab-start-characterisation.json, taken on the code as it was:
// a start that differs from it by one variable, one typed byte, one log line or
// the order of two waits fails a case here.
//
// What is recorded, for each case, in order: the accounts asked for, the waits
// (a sign-in refresh, the project check, the account folders) and the holds on
// the account, the program, arguments, folder and the app's own environment
// names and values the shell was started with, what was typed into it, what the
// tab was told, the log lines, and what the session is then known as (its
// details, its logging run, its watchdog); then what its kill left.
//
// Every name, folder and value here is made up. Windows only, as the other two
// records are; the cases for macOS and Linux stand the platform in.
// The REAL spawnPty, registry, packages, account list and project check run;
// only the doors named below are recorded.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { gitOk, installGitStandIn } from '../../helpers/git-threads'

type Rec = Record<string, unknown>
// A machine that runs a session of the app already carries its names (this test is often run from one), and the record
// holds what a start ADDS, so those names are cleared before anything is read. The two the test setup puts back before
// each test stay, and so does the switch that writes the record.
vi.hoisted(() => {
  for (const k of Object.keys(process.env)) {
    if (/^(CLAUDE|CCC_|ANTHROPIC_|GIT_|COLORFGBG$|SHELL$)/i.test(k) && !/^(CLAUDE_CONFIG_DIR|CCC_E2E_DATA_DIR|CCC_RECORD_TAB_START)$/i.test(k)) delete process.env[k]
  }
})
const h = vi.hoisted(() => ({
  journal: [] as Array<[string, unknown]>,
  root: '',
  resources: '',
  platform: null as NodeJS.Platform | null,
  settings: {} as Record<string, unknown>,
  bin: '' as string | null,
  loginClaude: null as { claude: string; path: string } | null,
  armed: false,
  refresh: null as Promise<void> | null,
  refusal: null as { code: string; providerId: string; message: string } | null,
  destroyed: false,
  ptyCount: 0,
  /** Project checks asked and not yet answered: nothing is settled while one is. */
  checking: 0,
  /** Run when the check of the start's folders and the resume list's has answered, before the start goes on. */
  checked: null as null | (() => void),
  /** While a list: a killed program's end is put here for the case to run, in place of ending by itself. */
  ending: null as null | Array<() => void>,
}))
const rec = (what: string, detail?: unknown): void => { h.journal.push([what, detail ?? null]) }
/** An object whose every method is recorded under its name. */
const recorder = vi.hoisted(() => (name: string, note: (what: string, detail: unknown) => void) =>
  new Proxy({}, { get: (_t, member) => (member === 'then' ? undefined : (...args: unknown[]) => { note(`${name} ${String(member)}`, args) }) }))

vi.mock('os', async (importOriginal) => {
  const real = await importOriginal<typeof import('os')>()
  const platform = (): NodeJS.Platform => h.platform ?? real.platform()
  return { ...real, platform, default: { ...real, platform } }
})
vi.mock('electron', () => ({
  app: { getPath: () => os.tmpdir(), getAppPath: () => process.cwd(), getVersion: () => '0.0.0-test', on: () => {}, quit: () => {} },
  ipcMain: { handle: () => {}, on: () => {} },
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => [] }),
  nativeTheme: { shouldUseDarkColors: false, on: () => {} },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
}))
/** The variables a start is not to hand on as it inherited them: each is set before every case, and the record says which
 *  of them the shell did not get. */
const INHERITED = [
  'CLAUDE_MULTI_SESSION_ID', 'CCC_AGENTS', 'CCC_SESSION_NAME', 'CCC_ASK_PROMPT', 'CCC_LEFT_OUT', 'CCC_CONFIG_DIR',
  'CCC_GATED_DIRS', 'CCC_SESSION_WORKTREE', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_CEILING_DIRECTORIES',
  'CLAUDE_CODE_DISABLE_AUTO_MEMORY',
]
vi.mock('node-pty', () => ({
  spawn: (file: string, args: string | string[], opts: Rec) => {
    const n = ++h.ptyCount
    const env = (opts.env ?? {}) as Rec
    const names = new Set(Object.keys(env).map((k) => k.toUpperCase()))
    rec('shell', { file, args, cwd: opts.cwd, cols: opts.cols, rows: opts.rows, name: opts.name ?? null, conpty: opts.useConpty ?? null })
    rec('shell environment', { env, notHandedOn: INHERITED.filter((k) => !names.has(k.toUpperCase())) })
    const exits: Array<(e: { exitCode: number }) => void> = []
    return {
      pid: 7000 + n, cols: 120, rows: 30, process: file, handleFlowControl: false,
      onData: () => ({ dispose: () => {} }),
      onExit: (cb: (e: { exitCode: number }) => void) => { exits.push(cb); return { dispose: () => {} } },
      write: (data: string) => { rec('typed', data) },
      resize: () => {}, pause: () => {}, resume: () => {}, clear: () => {},
      // A killed process ends a moment later, as a real one does. A case that fixes when holds the end (`h.ending`).
      kill: () => {
        rec('kill', n)
        const end = (): void => { for (const cb of [...exits]) cb({ exitCode: 0 }) }
        if (h.ending) h.ending.push(end)
        else setTimeout(end, 5)
      },
    }
  },
}))
vi.mock('../../../src/main/session-helper/manager', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/session-helper/manager')>()
  return {
    ...real,
    spawnPlainPty: (ctx: Rec, file: string, args: string[], opts: Rec) => {
      rec('plain shell asked', { elevated: ctx.elevated, plain: ctx.plain })
      return real.spawnPlainPty(ctx as never, file, args, opts as never)
    },
  }
})
vi.mock('../../../src/main/debug-logger', () => {
  const keep = (line: string): void => { if (/\[pty|\[profiles|\[managed-launch|\[claude-provider|\[launch|\[hooks|Claude|took over/.test(line)) rec('log', line) }
  return { logInfo: keep, logWarn: keep, logError: keep, logDebug: () => {} }
})
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.resources, getDataDirectory: () => h.resources, registerSetupHandlers: () => {} }))
vi.mock('../../../src/main/logging/logging-service', () => ({
  getLogSupervisor: () => recorder('log supervisor', rec),
  getTranscriptBinder: () => recorder('transcript binder', rec),
}))
vi.mock('../../../src/main/watchdog/watchdog-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/watchdog/watchdog-manager')>()),
  getWatchdogManager: () => recorder('watchdog', rec),
}))
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/conductor-mcp-server')>()),
  getConductorMcpPort: () => 0,
}))
vi.mock('../../../src/main/conductor-tools-switch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/conductor-tools-switch')>()),
  conductorToolsMasterOn: () => false,
}))
vi.mock('../../../src/main/hooks', () => ({ getGateway: () => null, isExactBindSourceActive: () => true }))
vi.mock('../../../src/main/hooks/per-session-settings', () => ({
  writeLocalSessionSettings: (sid: string, o: Rec) => {
    rec('per-session settings', { userPart: o.accountSettings ? 'as the account copy takes it' : 'none' })
    const file = path.join(h.root, 'sessions', `settings-${sid}.json`)
    fs.writeFileSync(file, '{}')
    return file
  },
  removeLocalSessionSettings: () => {},
  writeLocalSessionMcpConfig: (sid: string) => path.join(h.root, 'sessions', `mcp-${sid}.json`),
  removeLocalSessionMcpConfig: () => {},
  removeLocalSessionStatusUrl: () => {},
  getLocalSessionStatusUrlPath: (sid: string) => path.join(h.root, 'status-url', `${sid}.url`),
  getLocalSessionMcpConfigPath: (sid: string) => path.join(h.root, 'sessions', `mcp-${sid}.json`),
  writeLocalSessionStatusUrl: () => {},
  noteKeptLaunchStatusLine: () => {},
  sessionLaunchedWithoutAppStatusLine: () => false, sessionHooksDisabled: () => false,
}))
vi.mock('../../../src/main/claude-account-identity', () => ({
  captureClaudeAccount: (_sid: string, profile?: string) => { rec('account identity captured', profile ?? null) },
  clearClaudeAccount: () => {},
  getAccountIdentity: () => null,
  pushAccountIdentity: () => {},
  startWatchingAccountIdentity: (_sid: string, profile?: string) => { rec('account identity watched', profile ?? null) },
  stopWatchingAccountIdentity: () => {},
  getWatchedProfileId: () => null,
  getClaudeProfileId: () => undefined,
}))
/** What the app knows a session by is recorded; which sessions are live stays the app's own, since a start over a running
 *  tab reads whether the old program has reported its end. */
vi.mock('../../../src/main/session-registry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/session-registry')>()),
  updateSessionMeta: (meta: Rec) => { rec('session details', meta) },
  clearSessionMeta: () => {},
}))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/canvas/canvas-plugin', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/canvas/canvas-plugin')>()),
  ensureCanvasPlugin: () => path.join(h.root, 'plugin dir'),
}))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: (key: string) => (key === 'settings' ? h.settings : {}),
  readConfigChecked: (key: string) => ({ value: key === 'settings' ? h.settings : {}, outcome: 'ok' }),
  getConfigDir: () => path.join(h.resources, 'CONFIG'),
}))
/** The account list, the account rules and the account folders' variables are the app's own; what touches the machine's
 *  own sign-in or makes links is stood in, and each is recorded where it is asked. */
vi.mock('../../../src/main/account-profiles', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/account-profiles')>()
  return {
    ...real,
    setupProfileLinks: (id: string) => { rec('account folder links', id) },
    syncPrimaryCredentialsWithGlobal: () => { rec('primary sign-in sync') },
    backupProfileHomeToCanonical: () => {},
    checkProfileCredentialFolders: async (id: string) => { rec('account folders checked', id) },
  }
})
vi.mock('../../../src/main/providers/account-start', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/providers/account-start')>()
  return {
    withAccountHome: (env: Record<string, string>, home: string | null, context?: Rec) => {
      rec('account variables asked', { home, context: context ?? null })
      return real.withAccountHome(env, home, context as never)
    },
  }
})
vi.mock('../../../src/main/profile-consumers', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/profile-consumers')>()
  return {
    ...real,
    pendingProfileRefresh: (id: string) => { rec('refresh asked about', id); return h.refresh },
    acquireProfileConsumer: (id: string, opts: never) => {
      rec('account held', id)
      const release = real.acquireProfileConsumer(id, opts)
      return () => { rec('account released', id); release() }
    },
  }
})
vi.mock('../../../src/main/managed-launch-diagnostics', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/managed-launch-diagnostics')>()
  return {
    ...real,
    gateManagedLaunchDirs: (dirs: string[]) => { rec('project check', dirs); h.checking++; return real.gateManagedLaunchDirs(dirs).finally(() => { h.checking-- }) },
    gatePickerSiblingDirs: (dirs: string[], candidates: string[]) => {
      rec('project check of the picker folders', { dirs, candidates })
      h.checking++
      const answered = real.gatePickerSiblingDirs(dirs, candidates)
      const then = h.checked
      return (then ? answered.then((r) => { then(); return r }) : answered).finally(() => { h.checking-- })
    },
    recordManagedLaunchPreflight: (_sid: string, profile: string, _home: string, _env: Rec, gate: unknown, _kind: string, extra?: Rec) => { rec('launch report', { profile, gate: gate ?? null, extra: extra ?? {} }); return null },
  }
})
vi.mock('../../../src/main/launch-lookups-armed', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/launch-lookups-armed')>()),
  launchLookupsArmed: () => h.armed,
}))
vi.mock('../../../src/main/gsudo-lookup', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/gsudo-lookup')>()
  return {
    ...real,
    recentGsudo: (env: NodeJS.ProcessEnv) => (h.armed ? undefined : real.recentGsudo(env)),
    warmGsudo: () => { rec('gsudo look started') },
  }
})
vi.mock('../../../src/main/claude-cli-probe', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/claude-cli-probe')>()),
  claudeInLoginShellPathForLaunch: () => h.loginClaude,
  recentClaudeInLoginShellPath: () => h.loginClaude,
}))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: async () => ({ ok: true }) }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => ({ localLaunchRefusal: () => null, launchRefusal: () => h.refusal }) }))

const { spawnPty, killPty } = await import('../../../src/main/pty-manager')
const { registerProviderPackage, _resetProviderRegistryForTest } = await import('../../../src/main/providers/core')
const { createClaudePackage } = await import('../../../src/main/providers/claude')
const { composeProviders } = await import('../../../src/main/providers/compose')
const { _setProfileReadingForTest, _configureLoginEnvForTest } = await import('../../../src/main/login-env')
const { _setPickerGitLookupForTest } = await import('../../../src/main/resume-picker-worktrees')
const { claudeProjectDirName } = await import('../../../src/main/logging/transcript-discovery')

/** The environment the machine gave this test, before the test set anything: the record holds what a start added or
 *  changed, never what the machine already had. */
const AMBIENT: Readonly<Record<string, string | undefined>> = { ...process.env }
const FOLDER_NAME = "Zo\u00eb O'Neil [proj] (1)"

function standIn<T extends object>(real: T, over: Rec): T {
  const copy = Object.create(Object.getPrototypeOf(real) as object) as T
  Object.defineProperties(copy, Object.getOwnPropertyDescriptors(real))
  for (const [k, v] of Object.entries(over)) Object.defineProperty(copy, k, { value: v, writable: true, configurable: true, enumerable: true })
  return copy
}

let SID = ''
let caseNumber = 0
const fakeWin = {
  isDestroyed: () => h.destroyed,
  webContents: { send: (channel: string, ...args: unknown[]) => { rec('tab told', [channel, ...args]) } },
} as unknown as Parameters<typeof spawnPty>[0]

function register(): void {
  const claude = createClaudePackage()
  // The real session, with the program and its telemetry stood in: nothing is looked for on this machine, no file is watched.
  const claudeSession = standIn(claude.session, {
    resolveBinary: () => { if (h.bin === null) throw new Error('Claude Code is not installed (made up)'); return { cmd: h.bin, args: [] } },
    ingestSessionTelemetry: () => ({ stop: () => {} }),
  })
  _resetProviderRegistryForTest()
  registerProviderPackage({ ...claude, session: claudeSession })
  composeProviders()
}

/** Every value made comparable across machines: the test's own folders by name, separators as /, times as <t>. */
function normal(v: unknown, own: boolean = false): unknown {
  const roots = [[fs.realpathSync.native(h.root), '<root>'], [h.root, '<root>'], [SID, '<sid>']] as const
  if (typeof v === 'string') {
    let s = v
    for (const [from, to] of roots) {
      for (const f of [from, from.replace(/\\/g, '/'), from.replace(/\\/g, '\\\\')]) s = s.split(f).join(to)
    }
    return s.replace(/\\/g, '/').replace(/[A-Za-z]:\/windows\//gi, '<sysroot>/')
  }
  if (v === undefined) return '<undefined>'
  if (typeof v === 'number') return v > 1e12 ? '<t>' : v
  if (typeof v === 'function') return '<function>'
  if (Array.isArray(v)) return v.map((x) => normal(x))
  if (v && typeof v === 'object') {
    const out: Rec = {}
    for (const k of Object.keys(v).sort()) {
      if (own && AMBIENT[k] === (v as Rec)[k]) continue
      const key = own && k.toUpperCase() === 'PATH' ? 'PATH' : k
      // The names an added account's line clears are its assistant's list (launch-line-left-out.test.ts): here, that it is named.
      out[key] = own && k === 'CCC_LEFT_OUT' && (v as Rec)[k] !== 'inherited' ? '<the names the line clears>' : normal((v as Rec)[k], k === 'env' ? true : own)
    }
    return out
  }
  return v
}
function snapshot(): unknown {
  const out = normal([...h.journal]) as unknown[]
  h.journal.length = 0
  return out
}

const tick = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
/** Until nothing more has happened for a while: every wait answered and the typed lines written. */
async function settle(): Promise<void> {
  let seen = -1
  let quiet = 0
  for (let i = 0; i < 200 && quiet < 10; i++) {
    await tick(50)
    quiet = h.journal.length === seen && h.checking === 0 ? quiet + 1 : 0
    seen = h.journal.length
  }
}

const PRIMARY = 'profile-primary-000001'
const ADDED = 'profile-added-000002'
const OFF = 'profile-inactive-000003'
const project = (): string => path.join(h.root, FOLDER_NAME)
/** The account list as the app saves it, each account with its folder. */
function accounts(): void {
  const dir = path.join(h.resources, 'account-profiles')
  fs.mkdirSync(dir, { recursive: true })
  const profiles = [
    { id: PRIMARY, name: 'Made-up main', isPrimary: true },
    { id: ADDED, name: 'Made-up work' },
    { id: OFF, name: 'Made-up old', active: false },
  ]
  fs.writeFileSync(path.join(dir, 'profiles.json'), JSON.stringify({ profiles }))
  for (const p of profiles) fs.mkdirSync(path.join(dir, p.id), { recursive: true })
}
const projectSettings = (settings: Rec): void => {
  fs.mkdirSync(path.join(project(), '.claude'), { recursive: true })
  fs.writeFileSync(path.join(project(), '.claude', 'settings.json'), JSON.stringify(settings))
}
const gsudo = (): void => { fs.writeFileSync(path.join(h.root, 'bin', 'gsudo.exe'), '') }
const NPM = (): string => path.join(h.root, 'npm', 'claude.cmd')
const NATIVE = (): string => path.join(h.root, 'bin', 'claude.exe')

const start = (options: Rec = {}): string | null => {
  try { spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: project(), ...options } as never); return null } catch (e) { return (e as Error).message }
}

/** A start over the running tab, with the old program's end in the case's hand: on a real machine that end and the new
 *  start's project check come in either order, so each order is its own case. */
async function startOver(options: Rec, oldEnds: 'before the check answers' | 'after the check has answered'): Promise<string | null> {
  const ends: Array<() => void> = []
  const run = (): void => { for (const end of ends.splice(0)) end() }
  h.ending = ends
  const threw = start(options)
  h.ending = null
  if (oldEnds === 'before the check answers') run()
  await settle()
  run()
  await settle()
  return threw
}

interface Case { name: string; run: () => Promise<unknown> }
/** One start and what it did, then what its kill left. */
function one(name: string, setup: () => void, options: () => Rec): Case {
  return {
    name,
    run: async () => {
      setup()
      const threw = start(options())
      await settle()
      const started = snapshot()
      killPty(SID)
      await settle()
      return { started, threw: normal(threw), ended: snapshot() }
    },
  }
}
/** A start held for a sign-in refresh; `meanwhile` happens while it is held, then the refresh ends. */
function held(name: string, setup: () => void, options: () => Rec, meanwhile: () => unknown = () => null): Case {
  return {
    name,
    run: async () => {
      setup()
      let end: () => void = () => {}
      h.refresh = new Promise<void>((resolve) => { end = resolve })
      const threw = start(options())
      await settle()
      const whileHeld = snapshot()
      const also = meanwhile()
      await settle()
      const then = snapshot()
      h.refresh = null
      end()
      await settle()
      const started = snapshot()
      killPty(SID)
      await settle()
      return { whileHeld, threw: normal(threw), also: normal(also ?? null), then, started, ended: snapshot() }
    },
  }
}

const shellTab = (more: Rec = {}) => (): Rec => ({ shellOnly: true, ...more })
const signInTab = (more: Rec = {}) => (): Rec => ({ shellOnly: true, localAccountSignIn: true, ...more })
/** A plain terminal on an added account, restarted: both programs' order, then what its kill left. */
const restartedTerminal = (oldEnds: Parameters<typeof startOver>[1]): Case => ({
  name: `terminal: a Restart replaces the shell, the old one ending ${oldEnds}`,
  run: async () => {
    accounts()
    start({ shellOnly: true, profileId: ADDED })
    await settle()
    snapshot()
    const threw = await startOver({ shellOnly: true, profileId: ADDED }, oldEnds)
    const started = snapshot()
    killPty(SID)
    await settle()
    return { started, threw: normal(threw), ended: snapshot() }
  },
})
const restartRefused = (oldEnds: Parameters<typeof startOver>[1]): Case => ({
  name: `session: a Restart onto an account the project check refuses ends the tab once, the old program ending ${oldEnds}`,
  run: async () => {
    accounts(); h.bin = NPM()
    start({})
    await settle()
    snapshot()
    projectSettings({ apiKeyHelper: 'made-up-helper' })
    const threw = await startOver({ profileId: ADDED, startMark: 'made-up-mark' }, oldEnds)
    return { threw: normal(threw), all: snapshot() }
  },
})
const nothing = (): void => {}
const posix = (platform: NodeJS.Platform, shell: string) => (): void => { accounts(); h.platform = platform; process.env.SHELL = shell }

const cases: Case[] = [
  // A plain terminal.
  one('terminal: a plain terminal, its folder typed', nothing, shellTab()),
  one('terminal: a first-run command with its arguments and a secret', nothing, shellTab({ terminalSecret: 'made-up-secret', terminalOptions: { command: 'npm', args: 'start -- {secret}', hasSecretArg: true } })),
  one('terminal: command button secrets', nothing, shellTab({ commandSecrets: { btn1: 'made-up-button-secret' } })),
  one('terminal: the install tab looks programs up by full path only', nothing, shellTab({ terminalOptions: { command: 'npm install -g made-up-tool', noCommandSecrets: true } })),
  one('terminal: a Terminal only tab or a partner, which the session helper may carry', nothing, shellTab({ plainTerminal: true })),
  one('terminal: the Claude Code settings at their other values', () => { h.settings = { classicTerminalCopyPaste: false, clickableQuestions: true, disableBackgroundTasks: false, theme: 'light' } }, shellTab()),
  one('terminal: auto memory off', nothing, shellTab({ disableAutoMemory: true })),
  one('terminal: accounts set up, none named: no account', accounts, shellTab()),
  one('terminal: on an added account', accounts, shellTab({ profileId: ADDED })),
  one('terminal: on an inactive account it opens all the same', accounts, shellTab({ profileId: OFF })),
  one('terminal: its account is gone: it opens without one', accounts, shellTab({ profileId: 'profile-gone-000009' })),
  one('terminal: on an added account, refused by the project check', () => { accounts(); projectSettings({ apiKeyHelper: 'made-up-helper' }) }, shellTab({ profileId: ADDED })),
  held('terminal: on an added account, held for a sign-in refresh', accounts, shellTab({ profileId: ADDED })),
  one('terminal: elevated, gsudo found', gsudo, shellTab({ elevated: true })),
  one('terminal: elevated as the config says', gsudo, shellTab({ terminalOptions: { elevated: true, command: 'whoami' } })),
  one('terminal: elevated, no gsudo: refused', nothing, shellTab({ elevated: true })),
  one('terminal: elevated, the look for gsudo under way', () => { h.armed = true }, shellTab({ elevated: true })),
  one('terminal: the provider named is the other assistant', nothing, shellTab({ provider: 'codex' })),
  restartedTerminal('after the check has answered'),
  restartedTerminal('before the check answers'),
  one('terminal, Linux: the login shell, its folder typed', posix('linux', '/made-up/bin/zsh'), shellTab({ terminalOptions: { command: 'ls', args: '-la' } })),
  one('terminal, Linux: a shell that is not of the sh family gets no folder line', posix('linux', '/made-up/bin/fish'), shellTab()),
  one('terminal, Linux: elevated keeps the protective variables', posix('linux', '/made-up/bin/zsh'), shellTab({ elevated: true })),
  one('terminal, Linux: elevated with every setting off', () => { posix('linux', '/made-up/bin/bash')(); h.settings = { classicTerminalCopyPaste: false, clickableQuestions: true, disableBackgroundTasks: false } }, shellTab({ elevated: true })),
  one('terminal, macOS: the login shell', posix('darwin', '/made-up/bin/zsh'), shellTab()),

  // A sign-in tab.
  one('sign-in: on an added account, its line typed alone', () => { accounts(); h.bin = NPM() }, signInTab({ profileId: ADDED })),
  one('sign-in: on the computer\'s own account', () => { accounts(); h.bin = NATIVE() }, signInTab({ profileId: PRIMARY })),
  one('sign-in: with a first-run command, which is not typed', () => { accounts(); h.bin = NPM() }, signInTab({ profileId: ADDED, terminalOptions: { command: 'whoami' } })),
  one('sign-in: no account named: refused', () => { accounts(); h.bin = NPM() }, signInTab()),
  one('sign-in: its account is gone: refused', () => { accounts(); h.bin = NPM() }, signInTab({ profileId: 'profile-gone-000009' })),
  one('sign-in: its account is inactive: refused', () => { accounts(); h.bin = NPM() }, signInTab({ profileId: OFF })),
  one('sign-in: Claude Code not found: nothing started', () => { accounts(); h.bin = null }, signInTab({ profileId: ADDED })),
  one('sign-in: elevated is an elevated terminal, no sign-in', () => { accounts(); gsudo(); h.bin = NPM() }, signInTab({ profileId: ADDED, elevated: true })),
  one('sign-in: refused by the project check', () => { accounts(); h.bin = NPM(); projectSettings({ env: { CLAUDE_CODE_USE_BEDROCK: '1' } }) }, signInTab({ profileId: ADDED })),
  held('sign-in: held for a sign-in refresh', () => { accounts(); h.bin = NPM() }, signInTab({ profileId: ADDED })),
  held('sign-in: its assistant switched off while it was held', () => { accounts(); h.bin = NPM() }, signInTab({ profileId: ADDED }),
    () => { h.refusal = { code: 'provider-disabled', providerId: 'claude', message: 'Claude Code is switched off (made up).' }; return null }),
  one('sign-in, Linux: the sh-family login shell', () => { posix('linux', '/made-up/bin/zsh')(); h.bin = '/made-up/claude' }, signInTab({ profileId: ADDED })),
  one('sign-in, Linux: Claude Code found in the PATH of a shell outside the sh family', () => { posix('linux', '/made-up/bin/fish')(); h.bin = '/made-up/claude'; h.loginClaude = { claude: '/made-up/claude', path: '/made-up/path' } }, signInTab({ profileId: ADDED })),
  one('sign-in, Linux: no answer from a shell outside the sh family', () => { posix('linux', '/made-up/bin/fish')(); h.bin = 'claude' }, signInTab({ profileId: ADDED })),

  // A Claude Code session: which account, and what comes before its start.
  one('session: no accounts at all: this computer\'s own home', () => { h.bin = NPM() }, () => ({})),
  one('session: none named: the computer\'s own account', () => { accounts(); h.bin = NPM() }, () => ({})),
  one('session: an added account', () => { accounts(); h.bin = NPM() }, () => ({ profileId: ADDED })),
  one('session: an added account, a direct start', () => {
    accounts(); h.bin = NATIVE()
    _setProfileReadingForTest({ changes: [], startedPath: '', fingerprint: 'f', at: Date.now() })
  }, () => ({ profileId: ADDED })),
  one('session: the account its config remembers', () => { accounts(); h.bin = NPM() }, () => ({ profileId: ADDED, configId: 'made-up-config', configLabel: 'Made-up config' })),
  one('session: a folder that is not a git checkout', () => { accounts(); h.bin = NPM(); fs.rmdirSync(path.join(project(), '.git')) }, () => ({ profileId: ADDED })),
  one('session: a folder that is the user\'s home', () => { accounts(); h.bin = NPM(); fs.mkdirSync(path.join(h.root, 'home', '.git')) }, () => ({ profileId: ADDED, cwd: path.join(h.root, 'home') })),
  one('session: auto memory off on an added account', () => { accounts(); h.bin = NPM() }, () => ({ profileId: ADDED, disableAutoMemory: true })),
  one('session: its account is gone: refused', () => { accounts(); h.bin = NPM() }, () => ({ profileId: 'profile-gone-000009' })),
  one('session: an id that is no account\'s: refused', () => { accounts(); h.bin = NPM() }, () => ({ profileId: '../elsewhere' })),
  one('session: its account is inactive: refused', () => { accounts(); h.bin = NPM() }, () => ({ profileId: OFF })),
  one('session: refused by the project check', () => { accounts(); h.bin = NPM(); projectSettings({ apiKeyHelper: 'made-up-helper' }) }, () => ({ profileId: ADDED })),
  one('session: a named account whose project settings name a provider: refused', () => { accounts(); h.bin = NPM(); projectSettings({ env: { CLAUDE_CODE_USE_VERTEX: '1', ANTHROPIC_BASE_URL: 'http://made-up.invalid' } }) }, () => ({ profileId: ADDED })),
  one('session: the computer\'s own account is checked too', () => { accounts(); h.bin = NPM(); projectSettings({ apiKeyHelper: 'made-up-helper' }) }, () => ({})),
  one('session: Ask Conductor on an added account, git limited to its folder', () => { accounts(); h.bin = NPM() }, () => ({ profileId: ADDED, isAsk: true, askPrompt: 'How do I add a made-up machine?' })),
  one('session: Ask Conductor with no accounts', () => { h.bin = NPM() }, () => ({ isAsk: true })),
  one('session: an opening question on a launch that is not Ask Conductor\'s', () => { h.bin = NPM() }, () => ({ askPrompt: 'ignored' })),
  one('session: the resume list on an added account', () => { accounts(); h.bin = NPM() }, () => ({ profileId: ADDED, useResumePicker: true })),
  one('session: a restored conversation from another folder is checked there too', () => { accounts(); h.bin = NPM() }, () => ({ profileId: ADDED, resume: { uuid: '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b', cwd: path.join(h.root, 'elsewhere') } })),
  one('session: named as the default assistant', () => { h.bin = NPM() }, () => ({ provider: 'claude', configLabel: 'Made-up config' })),
  held('session: held for a sign-in refresh, then the project check', () => { accounts(); h.bin = NPM() }, () => ({ profileId: ADDED })),
  held('session: ended while it is held', () => { accounts(); h.bin = NPM() }, () => ({ profileId: ADDED }), () => { killPty(SID); return null }),
  held('session: a second start of the tab while the first is held', () => { accounts(); h.bin = NPM() }, () => ({ profileId: ADDED }), () => start({ profileId: ADDED, model: 'opus' })),
  held('session: its assistant switched off while it was held', () => { accounts(); h.bin = NPM() }, () => ({ profileId: ADDED }),
    () => { h.refusal = { code: 'provider-disabled', providerId: 'claude', message: 'Claude Code is switched off (made up).' }; return null }),
  held('session: the window gone while it was held', () => { accounts(); h.bin = NPM() }, () => ({ profileId: ADDED }), () => { h.destroyed = true; return null }),
  {
    name: 'session: ended while the project check runs',
    run: async () => {
      accounts(); h.bin = NPM()
      const threw = start({ profileId: ADDED })
      killPty(SID)
      await settle()
      return { threw: normal(threw), all: snapshot() }
    },
  },
  restartRefused('after the check has answered'),
  restartRefused('before the check answers'),

  // A folder that changes while the project check runs, and the folders a resume list may open.
  {
    name: 'session: its configured folder removed while the project check runs: refused',
    run: async () => {
      accounts(); h.bin = NPM()
      const threw = start({ profileId: ADDED })
      // The check is asked in a later turn than the start, so the folder is gone before anything of it is read.
      fs.rmdirSync(path.join(project(), '.git'))
      fs.rmdirSync(project())
      await settle()
      const started = snapshot()
      killPty(SID)
      await settle()
      return { started, threw: normal(threw), ended: snapshot() }
    },
  },
  {
    name: 'session: the folder of the conversation it resumes appears after the project check: refused',
    run: async () => {
      accounts(); h.bin = NPM()
      const later = path.join(h.root, 'appears later')
      const uuid = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c'
      const kept = path.join(h.root, 'home', '.claude', 'projects', claudeProjectDirName(later))
      fs.mkdirSync(kept, { recursive: true })
      fs.writeFileSync(path.join(kept, `${uuid}.jsonl`), '{}\n')
      h.checked = () => { fs.mkdirSync(later) }
      const threw = start({ profileId: ADDED, resume: { uuid, cwd: later } })
      await settle()
      const started = snapshot()
      killPty(SID)
      await settle()
      return { started, threw: normal(threw), ended: snapshot() }
    },
  },
  {
    name: 'session: the resume list with a clean worktree and a refused one: only the clean one joins the checked folders',
    run: async () => {
      accounts(); h.bin = NPM()
      const clean = path.join(h.root, 'clean tree')
      const refused = path.join(h.root, 'refused tree')
      fs.mkdirSync(clean)
      fs.mkdirSync(path.join(refused, '.claude'), { recursive: true })
      fs.writeFileSync(path.join(refused, '.claude', 'settings.json'), JSON.stringify({ apiKeyHelper: 'made-up-helper' }))
      // git is stood in: the list it answers is this one, and no program is started.
      _setPickerGitLookupForTest(async () => path.join(h.root, 'bin', 'git.exe'))
      const listing = installGitStandIn((job) => {
        rec('git asked', { program: job.program, args: job.args, folder: job.file })
        return gitOk([project(), clean, refused].map((d) => `worktree ${d}\nHEAD ${'0'.repeat(40)}\nbranch refs/heads/made-up\n`).join('\n'))
      })
      try {
        const threw = start({ profileId: ADDED, useResumePicker: true })
        await settle()
        const started = snapshot()
        killPty(SID)
        await settle()
        return { started, threw: normal(threw), ended: snapshot() }
      } finally {
        listing.restore()
      }
    },
  },
  // Ask Conductor started directly: the shell profile's difference is applied to the start, and its Git limit after it.
  {
    name: 'session: Ask Conductor started directly: git is limited again after the shell profile',
    run: async () => {
      accounts(); h.bin = NATIVE()
      // The profile's value of a name is applied only where this process has none of its own for it.
      delete process.env.GIT_DIR
      delete process.env.GIT_WORK_TREE
      const set = (name: string): { upper: string; name: string; value: string } => ({ upper: name, name, value: 'made-up-value' })
      _setProfileReadingForTest({ changes: ['GIT_DIR', 'GIT_WORK_TREE', 'MADE_UP_FROM_PROFILE'].map(set), startedPath: '', fingerprint: 'f', at: Date.now() })
      const threw = start({ profileId: ADDED, isAsk: true })
      await settle()
      const env = (h.journal.find(([what]) => what === 'shell environment')?.[1] as { env: Rec }).env
      expect(env.MADE_UP_FROM_PROFILE, 'the profile was applied').toBe('made-up-value')
      expect(env.GIT_CEILING_DIRECTORIES).toBe(h.root)
      expect(Object.keys(env).filter((k) => /^GIT_(DIR|WORK_TREE)$/i.test(k))).toEqual([])
      const started = snapshot()
      killPty(SID)
      await settle()
      return { started, threw: normal(threw), ended: snapshot() }
    },
  },
]

const RECORD = path.join(__dirname, '..', '..', 'fixtures', 'tab-start-characterisation.json')
const recording = process.env.CCC_RECORD_TAB_START === '1'
const recorded = recording ? {} : (JSON.parse(fs.readFileSync(RECORD, 'utf8')) as Record<string, unknown>)
const produced: Record<string, unknown> = {}

const madeRoots: string[] = []
const saved: Record<string, string | undefined> = {}
for (const k of ['USERPROFILE', 'HOME', 'PATH', 'SHELL', ...INHERITED]) saved[k] = process.env[k]
function restore(): void {
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
}

beforeEach(() => {
  h.ending = null
  h.checked = null
  try { killPty(SID) } catch { /* nothing running */ }
  restore()
  SID = `cc${String(++caseNumber).padStart(22, '0')}`
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'tab-start-char-')))
  madeRoots.push(h.root)
  h.resources = path.join(h.root, 'resources')
  for (const d of ['resources', FOLDER_NAME, path.join(FOLDER_NAME, '.git'), 'elsewhere', 'bin', 'npm', 'plugin dir', 'sessions', 'home']) fs.mkdirSync(path.join(h.root, d), { recursive: true })
  // The user's home and PATH are the test's own, so nothing of the machine's is read or recorded.
  process.env.USERPROFILE = path.join(h.root, 'home')
  process.env.HOME = path.join(h.root, 'home')
  process.env.PATH = path.join(h.root, 'bin')
  for (const k of INHERITED) process.env[k] = 'inherited'
  Object.assign(h, { platform: null, settings: {}, bin: '', loginClaude: null, armed: false, refresh: null, refusal: null, destroyed: false, ptyCount: 0, checking: 0 })
  _configureLoginEnvForTest(null)
  _setProfileReadingForTest(null)
  _setPickerGitLookupForTest(async () => null)
  register()
  h.journal.length = 0
})
afterAll(() => {
  // TEST CLEANUP GUARD: only this test's own folders directly under the temp folder.
  for (const root of madeRoots) {
    if (path.basename(root).startsWith('tab-start-char-') && path.dirname(root) === fs.realpathSync.native(os.tmpdir())) fs.rmSync(root, { recursive: true, force: true })
  }
  restore()
  _resetProviderRegistryForTest()
  _configureLoginEnvForTest(null)
  _setPickerGitLookupForTest(null)
  if (recording) fs.writeFileSync(RECORD, JSON.stringify(produced, null, 2) + '\n')
})

describe.skipIf(process.platform !== 'win32')('what comes before a tab starts on this computer, and what its shell is started with: as recorded', () => {
  for (const c of cases) {
    it(`tab start: ${c.name}`, { timeout: 30_000 }, async () => {
      const got = await c.run()
      if (recording) { produced[c.name] = got; return }
      expect(got).toEqual(recorded[c.name])
    })
  }
  it('the record holds exactly these cases', () => {
    if (recording) return
    expect(Object.keys(recorded).sort()).toEqual(cases.map((c) => c.name).sort())
  })
})
