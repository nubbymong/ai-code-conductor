// 2.1.3-beta.39 (the harness definition, the launch move, part one): what a
// local Claude Code launch does, recorded BEFORE its body left the PTY manager
// for its own package (providers/claude/local-launch.ts), as the second
// harness's launch was recorded before it moved (local-launch-characterisation.test.ts).
// The move commit did edit this file and its record
// (tests/fixtures/claude-local-launch-characterisation.json), once: it dropped
// the code-review registration observations (28 registrations and 71
// releases) and the two review stand-ins that recorded them, because those
// stand-ins name the second harness's review calls, which a new file may not
// do under the legacy-name gate. It added no line to the record and changed
// none of the rest, so a launch line that changed by one byte, a file written
// in another order or a log line said another way fails a case here.
// The record was taken again after that, always on the manager as it was and
// never on the moved start, three times: for the five variables a launch
// stamps, for the length a refused line states (the machine's own folder
// spelling, now a placeholder), and for the code-review registration, which is
// now read from the app's own registry (reviewRegistrationOf, below) in place
// of a stand-in. Each time the moved start produced it case for case, which is
// what the move is held to.
// 2.1.3-beta.42 (#861) took it again for a change of behaviour: the launch asks
// Claude Code for five more hook events (four, then PermissionDenied). Those
// keys in the recorded hooks blocks are all that differed.
// 2.1.3-beta.43 took it again for one more: a launch on an added account asks
// for the user's part of its settings file as the account's copy takes it
// (userPart), and a typed line on an added account clears what the environment
// names (CCC_LEFT_OUT) before it starts Claude Code.
//
// What is recorded, for each case, in order: the program, arguments, folder
// and the app's own environment names the terminal was started with (node-pty
// is the one door; nothing runs), what was typed into it and when, each
// per-session file the launch asked for (settings, tool config, status line
// address, plugin folder), the settings file's hooks block as it was written,
// the gateway token, the account identity the launch captured, the
// telemetry it subscribed to, the Ask question, the log lines, and the session's
// code-review registration (the folder it was registered for, read from the
// app's own registry, after the launch and again after the end); then what the
// session's kill unbound, and the throw when the launch refused.
//
// Windows only: Claude Code's direct start, the PowerShell line and its quoting
// are Windows' (the direct start's own suite is skipped elsewhere too).
// The REAL spawnPty, registry, Claude Code package and launch line builders run;
// only the doors named above are recorded.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

type Rec = Record<string, unknown>
// The names a launch stamps are the app's own; a machine that runs a session of the app already carries them (this
// test is often run from one), and the record holds what a launch ADDS, so those names are cleared before anything is
// read: the record is then the same on every machine. The two names the test setup puts back before each test stay,
// and so does the switch that writes the record.
vi.hoisted(() => {
  for (const k of Object.keys(process.env)) {
    if (/^(CLAUDE|CCC_|ANTHROPIC_|COLORFGBG$)/i.test(k) && !/^(CLAUDE_CONFIG_DIR|CCC_E2E_DATA_DIR|CCC_RECORD_CLAUDE_LAUNCH)$/i.test(k)) delete process.env[k]
  }
})
const h = vi.hoisted(() => ({
  journal: [] as Array<[string, unknown]>,
  root: '',
  resources: '',
  held: false,
  gateway: false,
  mcpPort: 0,
  toolsOn: false,
  settings: {} as Record<string, unknown>,
  bin: '',
  ptyCount: 0,
  exits: [] as Array<() => void>,
  settingsFileOk: true,
  mcpFileOk: true,
  profileKnown: false,
  inactive: false,
}))
const rec = (what: string, detail?: unknown): void => { h.journal.push([what, detail ?? null]) }

vi.mock('electron', () => ({
  app: { getPath: () => os.tmpdir(), getAppPath: () => process.cwd(), getVersion: () => '0.0.0-test', on: () => {}, quit: () => {} },
  ipcMain: { handle: () => {}, on: () => {} },
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => [] }),
  nativeTheme: { shouldUseDarkColors: false, on: () => {} },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
}))
/** The spawn door: node-pty, which spawnAgentPty and spawnPlainPty reach when the session helper holds nothing. */
function fakePty(file: string, opts: Rec, kind: string): Rec {
  const n = ++h.ptyCount
  const exits: Array<(e: { exitCode: number }) => void> = []
  const proc: Rec = {
    pid: 7000 + n, cols: 120, rows: 30, process: file, handleFlowControl: false,
    onData: () => ({ dispose: () => {} }),
    onExit: (cb: (e: { exitCode: number }) => void) => { exits.push(cb); return { dispose: () => {} } },
    write: (data: string) => { rec('write', data) },
    resize: () => {}, pause: () => {}, resume: () => {}, clear: () => {},
    kill: () => { rec('kill', n) },
  }
  h.exits.push(() => { for (const cb of [...exits]) cb({ exitCode: 0 }) })
  rec('spawn', { kind, file, cwd: opts.cwd, cols: opts.cols, rows: opts.rows, conpty: opts.useConpty ?? null })
  return proc
}
vi.mock('node-pty', () => ({
  spawn: (file: string, args: string | string[], opts: Rec) => {
    const proc = fakePty(file, opts, 'node-pty')
    rec('spawn args', { args, env: opts.env })
    return proc
  },
}))
vi.mock('../../../src/main/session-helper/manager', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/session-helper/manager')>()
  const { HelperPty } = await import('../../../src/main/session-helper/helper-pty')
  return {
    ...real,
    spawnAgentPty: (ctx: { sessionId: string; kind: string }, file: string, args: string[] | string, opts: Rec) => {
      if (!h.held) return real.spawnAgentPty(ctx as never, file, args, opts as never)
      const proc = fakePty(file, opts, `held ${ctx.kind}`)
      rec('spawn args', { args, env: opts.env })
      const held = Object.create(HelperPty.prototype) as Rec
      for (const [k, v] of Object.entries(proc)) Object.defineProperty(held, k, { value: v, writable: true, configurable: true })
      return held
    },
  }
})
vi.mock('../../../src/main/debug-logger', () => {
  // The refusal to register the home folder for a review is read as the registration itself (reviewReading below), not as the line that says it.
  const keep = (line: string): void => { if (!/_review NOT registered/.test(line) && /\[pty|\[profiles|\[hooks|Claude|claude_review|canvas|took over|kept for this tab/.test(line)) rec('log', line) }
  return { logInfo: keep, logWarn: keep, logError: keep }
})
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.resources, getDataDirectory: () => h.resources, registerSetupHandlers: () => {} }))
vi.mock('../../../src/main/logging/logging-service', () => ({ getLogSupervisor: () => null, getTranscriptBinder: () => null }))
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/conductor-mcp-server')>()),
  getConductorMcpPort: () => h.mcpPort,
  registerClaudeReviewSession: (sid: string, cwd: string) => { rec('registerClaudeReviewSession', { sid, cwd }) },
  releaseMcpSessionProvider: (sid: string) => { rec('releaseMcpSessionProvider', sid) },
  recordHeldToolSession: (sid: string, provider: string) => { rec('recordHeldToolSession', { sid, provider }) },
}))
vi.mock('../../../src/main/conductor-tools-switch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/conductor-tools-switch')>()),
  conductorToolsMasterOn: () => h.toolsOn,
}))
vi.mock('../../../src/main/hooks', () => ({
  getGateway: () => (h.gateway ? {
    status: () => ({ listening: true, port: 4545 }),
    registerSession: (sid: string) => { rec('gateway token', sid); return `secret-${sid}` },
    unregisterSession: (sid: string) => { rec('gateway drop', sid) },
  } : null),
  isExactBindSourceActive: () => true,
}))
// The settings file the hooks block is written to: the secure token-file writer is the one door (the content is recorded as written).
vi.mock('../../../src/main/hooks/session-token-files', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/hooks/session-token-files')>()),
  writeSessionTokenFile: (file: string, content: string, opts: Rec) => { rec('token file written', { file: path.basename(file), content: JSON.parse(content) as unknown, holdsSecret: opts.holdsSecret ?? null }) },
}))
vi.mock('../../../src/main/hooks/per-session-settings', () => ({
  writeLocalSessionSettings: (sid: string, o: Rec) => {
    rec('writeLocalSessionSettings', { sid, disableWorkflows: o.disableWorkflows, resourcesDir: o.resourcesDir ?? null, allowCanvasTools: o.allowCanvasTools, ...(o.accountSettings ? { userPart: 'as the account copy takes it' } : {}) })
    const file = path.join(h.root, 'sessions', `settings-${sid}.json`)
    if (h.settingsFileOk) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, '{}') }
    return file
  },
  removeLocalSessionSettings: (sid: string) => { rec('remove settings file', sid) },
  writeLocalSessionMcpConfig: (sid: string, conductorOn: boolean) => {
    rec('writeLocalSessionMcpConfig', { sid, conductorOn })
    const file = path.join(h.root, 'sessions', `mcp-${sid}.json`)
    if (h.mcpFileOk) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, '{}') }
    return file
  },
  removeLocalSessionMcpConfig: (sid: string) => { rec('remove mcp file', sid) },
  removeLocalSessionStatusUrl: (sid: string) => { rec('remove status-url file', sid) },
  getLocalSessionStatusUrlPath: (sid: string) => path.join(h.root, 'status-url', `${sid}.url`),
  getLocalSessionMcpConfigPath: (sid: string) => path.join(h.root, 'sessions', `mcp-${sid}.json`),
  writeLocalSessionStatusUrl: (sid: string, url: string) => { rec('write status-url file', { sid, url }) },
  noteKeptLaunchStatusLine: (sid: string) => { rec('noteKeptLaunchStatusLine', sid) },
  sessionLaunchedWithoutAppStatusLine: () => false, sessionHooksDisabled: () => false,
}))
vi.mock('../../../src/main/claude-account-identity', () => ({
  captureClaudeAccount: (sid: string, profile?: string) => { rec('captureClaudeAccount', { sid, profile: profile ?? null }) },
  clearClaudeAccount: (sid: string) => { rec('clearClaudeAccount', sid) },
  getAccountIdentity: () => null,
  pushAccountIdentity: (sid: string) => { rec('pushAccountIdentity', sid) },
  startWatchingAccountIdentity: (sid: string, profile?: string) => { rec('startWatchingAccountIdentity', { sid, profile: profile ?? null }) },
  stopWatchingAccountIdentity: (sid: string) => { rec('stopWatchingAccountIdentity', sid) },
  getWatchedProfileId: () => null,
  getClaudeProfileId: () => undefined,
}))
vi.mock('../../../src/main/session-registry', () => ({ updateSessionMeta: () => {}, clearSessionMeta: () => {}, markPtySessionAlive: () => {}, markPtySessionGone: () => {}, isPtySessionLive: () => true }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/canvas/canvas-plugin', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/canvas/canvas-plugin')>()),
  ensureCanvasPlugin: () => { rec('ensureCanvasPlugin'); return path.join(h.root, 'plugin dir') },
}))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: (key: string) => (key === 'settings' ? h.settings : {}),
  readConfigChecked: (key: string) => ({ value: key === 'settings' ? h.settings : {}, outcome: 'ok' }),
  getConfigDir: () => h.resources,
}))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  isValidProfileId: (id: string) => h.profileKnown && id === 'prof-1',
  getPrimaryProfileId: () => null,
  getProfileConfigDir: (id: string) => path.join(h.root, 'profiles', id),
  setupProfileLinks: (id: string) => { rec('setupProfileLinks', id) },
  syncPrimaryCredentialsWithGlobal: () => {},
  backupProfileHomeToCanonical: () => {},
  pendingProfileRefresh: () => null,
  checkProfileCredentialFolders: async () => {},
  assertAccountActive: (id: string) => { if (h.inactive) throw new Error('inactive account ' + id) },
  assertSignInTabAccountActive: (id: string) => { if (h.inactive) throw new Error('inactive account ' + id) },
  recordManagedLaunchPreflight: () => {},
}))
// The account folder's variables, as the profile home puts them (the one door the launch reaches the profile store by).
vi.mock('../../../src/main/providers/account-start', () => ({
  withAccountHome: (env: Record<string, string>, home: string | null, context?: Rec) => {
    rec('withProfileHome', { home, launchId: context?.launchId, cwd: context?.cwd, probe: context?.probe, projectGate: context?.projectGate ?? null })
    return home ? { ...env, USERPROFILE: home, HOME: home } : env
  },
}))
vi.mock('../../../src/main/managed-launch-diagnostics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/managed-launch-diagnostics')>()),
  gateManagedLaunchDirs: async (dirs: string[]) => { rec('project gate', dirs); return { status: 'clean' } },
  gatePickerSiblingDirs: async (dirs: string[]) => ({ launch: dirs, clean: [] }),
}))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: async () => ({ ok: true }) }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => ({ localLaunchRefusal: () => null, launchRefusal: () => null }) }))
vi.mock('../../../src/main/session-input', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/session-input')>()),
  askQuestion: async (_win: unknown, sid: string, question: string) => { rec('askQuestion', { sid, question }); return { ok: true } },
}))

const { spawnPty, killPty } = await import('../../../src/main/pty-manager')
const { registerProviderPackage, _resetProviderRegistryForTest } = await import('../../../src/main/providers/core')
const { createClaudePackage } = await import('../../../src/main/providers/claude')
const { composeProviders } = await import('../../../src/main/providers/compose')
const { _setProfileReadingForTest, _configureLoginEnvForTest } = await import('../../../src/main/login-env')
const { HelperPty } = await import('../../../src/main/session-helper/helper-pty')
const { claudeProjectDirName } = await import('../../../src/main/logging/transcript-discovery')
const { reviewRegistrationOf } = await import('../../../src/main/conductor-mcp-server')

/** The environment the machine gave this test, before the test set anything: a launch's recorded environment holds
 *  what the launch added or changed (the app's own names and values), never what the machine already had. */
const AMBIENT: Readonly<Record<string, string | undefined>> = { ...process.env }
const FOLDER_NAME = "Zo\u00eb O'Neil [proj] (1)"

/** `real` with the members in `over` in place of its own (its prototype and its own members kept). */
function standIn<T extends object>(real: T, over: Rec): T {
  const copy = Object.create(Object.getPrototypeOf(real) as object) as T
  Object.defineProperties(copy, Object.getOwnPropertyDescriptors(real))
  for (const [k, v] of Object.entries(over)) Object.defineProperty(copy, k, { value: v, writable: true, configurable: true, enumerable: true })
  return copy
}

let SID = ''
let caseNumber = 0
const fakeWin = { isDestroyed: () => false, webContents: { send: () => {} } } as unknown as Parameters<typeof spawnPty>[0]

function register(over: Rec = {}): void {
  const claude = createClaudePackage()
  // The real session, with the binary and its telemetry stood in: nothing is looked for on this machine, and no file is watched.
  const claudeSession = standIn(claude.session, {
    resolveBinary: () => ({ cmd: h.bin, args: [] }),
    ingestSessionTelemetry: (sid: string) => { rec('telemetry', { sid }); return { stop: () => { rec('telemetry stop', sid) } } },
    ...over,
  })
  _resetProviderRegistryForTest()
  registerProviderPackage({ ...claude, session: claudeSession })
  // The rest of the app's packages as the app registers them (nothing of them is read by a launch recorded here).
  composeProviders()
}

/** Every value made comparable across machines: the test's own folders by name, separators as /, times as <t>, functions by kind. */
function normal(v: unknown, own: boolean = false): unknown {
  const roots = [[fs.realpathSync.native(h.root), '<root>'], [h.root, '<root>'], [os.homedir(), '<home>'], [realOrSame(os.homedir()), '<home>'], [SID, '<sid>'], [`secret-${SID}`, '<secret>']] as const
  if (typeof v === 'string') {
    let s = v
    for (const [from, to] of roots) {
      for (const f of [from, from.replace(/\\/g, '/'), from.replace(/\\/g, '\\\\')]) s = s.split(f).join(to)
    }
    // The system folder is spelled by the machine (C:\WINDOWS on one, C:\Windows on another).
    // The length of a refused command line is the length of the test's own folders' spelling, which a machine chooses.
    return s.replace(/\\/g, '/').replace(/[A-Za-z]:\/windows\//gi, '<sysroot>/').replace(/about \d+ characters long/, 'about <n> characters long')
  }
  if (v === undefined) return '<undefined>'
  if (typeof v === 'number') return v > 1e12 ? '<t>' : v
  if (typeof v === 'function') return '<function>'
  if (Array.isArray(v)) return v.map((x) => normal(x))
  if (v && typeof v === 'object') {
    if (v instanceof HelperPty) return '<held terminal>'
    const out: Rec = {}
    for (const k of Object.keys(v).sort()) {
      if (own && AMBIENT[k] === (v as Rec)[k]) continue
      // What an added account's typed line clears is its assistant's list (launch-line-left-out.test.ts): here, that it is named.
      out[k] = own && k === 'CCC_LEFT_OUT' ? '<the names the line clears>' : normal((v as Rec)[k], k === 'env' ? true : own)
    }
    return out
  }
  return v
}
function realOrSame(p: string): string {
  try { return fs.realpathSync.native(p) } catch { return p }
}

const tick = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
/** The session's code-review registration as the app's own reader gives it: the folder its review would run in (a launch
 *  registers the folder it ACTUALLY started in, after any resume override, and never the home folder) and how many reviews
 *  the session is registered for, or null (none). The real registry is read; nothing is stood in. */
function reviewReading(): unknown {
  const reading = reviewRegistrationOf(SID)
  return reading === null ? null : { folder: reading.cwd, reviews: reading.tools.length }
}
function snapshot(): unknown {
  const out = normal([...h.journal]) as unknown[]
  h.journal.length = 0
  return out
}

interface Case { name: string; run: () => Promise<unknown> | unknown }
const project = (): string => path.join(h.root, FOLDER_NAME)
const UUID_A = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b'
/** The named account of a case: its folder is there, and the profile store knows it. */
const withAccount = (): void => { h.profileKnown = true; fs.mkdirSync(path.join(h.root, 'profiles', 'prof-1'), { recursive: true }) }

/** A launch, what it left, then its kill (the unbind). Launches are asked at `tail`. */
function launchCase(name: string, setup: () => void, options: () => Rec = () => ({}), tail: 'kill' | 'exit' = 'kill', wait = 450): Case {
  return {
    name,
    run: async () => {
      setup()
      let threw: string | null = null
      try { spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: project(), ...options() } as never) } catch (e) { threw = (e as Error).message }
      await tick(wait)
      rec('review registration', reviewReading())
      const launched = snapshot()
      if (tail === 'kill') { try { killPty(SID) } catch { /* not started */ } } else { h.exits.at(-1)?.() }
      await tick(20)
      rec('review registration', reviewReading())
      return { launched, threw: normal(threw), unbound: snapshot() }
    },
  }
}

const NATIVE = (): string => path.join(h.root, 'bin', 'claude.exe')
const NPM = (): string => path.join(h.root, 'npm', 'claude.cmd')
const AGENTS = [{ name: 'reviewer', description: 'Reviews "it"', prompt: "O'Neil's 100% & C:\\temp\\" }]
const SECRET = 'sk-made-up-profile-value-91c2'
const readingInHand = (): void => {
  _setProfileReadingForTest({
    changes: [
      { upper: 'HTTPS_PROXY', name: 'HTTPS_PROXY', value: 'http://profile-proxy' },
      { upper: 'MY_TOKEN', name: 'MY_TOKEN', value: SECRET },
    ],
    startedPath: '', fingerprint: 'f', at: Date.now(),
  })
}

const cases: Case[] = [
  launchCase('a native claude.exe with the profile read: it starts directly, nothing typed', () => { h.bin = NATIVE(); readingInHand() }),
  launchCase('a native claude.exe, the agent templates: one argument', () => { h.bin = NATIVE(); readingInHand() }, () => ({ agentsConfig: AGENTS })),
  launchCase('a native claude.exe with no profile read: PowerShell and the line typed', () => { h.bin = NATIVE() }),
  launchCase('Start in PowerShell on: PowerShell and the line typed', () => { h.bin = NATIVE(); h.settings = { startClaudeInPowerShell: true }; readingInHand() }),
  launchCase('an npm install: PowerShell and the line typed', () => { h.bin = NPM(); readingInHand() }),
  launchCase('the agent templates on the PowerShell line ride the environment', () => { h.bin = NPM() }, () => ({ agentsConfig: AGENTS })),
  launchCase('model, effort, permission mode and extra arguments', () => { h.bin = NATIVE(); readingInHand() }, () => ({ model: 'opus[1m]', effortLevel: 'high', permissionMode: 'plan', extraArgs: '--verbose --add-dir C:/x' })),
  launchCase('model, effort and extra arguments on the PowerShell line', () => { h.bin = NPM() }, () => ({ model: 'opus[1m]', effortLevel: 'high', permissionMode: 'acceptEdits', extraArgs: '--verbose --add-dir C:/x' })),
  launchCase('the resume list ("Restart and pick"): its script not ready', () => { h.bin = NPM() }, () => ({ useResumePicker: true })),
  launchCase('the resume list with its script ready', () => { h.bin = NPM(); fs.mkdirSync(path.join(h.resources, 'scripts'), { recursive: true }); fs.writeFileSync(path.join(h.resources, 'scripts', 'resume-picker.js'), '//') }, () => ({ useResumePicker: true })),
  launchCase('exact resume of a restored tab\'s conversation, its transcript there', () => {
    h.bin = NPM()
    const folder = path.join(h.root, 'elsewhere')
    const dir = path.join(os.homedir(), '.claude', 'projects', claudeProjectDirName(folder))
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, `${UUID_A}.jsonl`), `${JSON.stringify({ cwd: folder })}\n`)
  }, () => ({ resume: { uuid: UUID_A, cwd: path.join(h.root, 'elsewhere') } })),
  launchCase('exact resume whose transcript is not there: dropped, the launch goes on', () => { h.bin = NPM() }, () => ({ resume: { uuid: UUID_A, cwd: path.join(h.root, 'no-such-folder') } })),
  // A configured folder that is the user's home (or above it) is never registered for a code review: the root would be the home folder.
  launchCase('a launch in the home folder: started, and registered for no code review', () => { h.bin = NPM() }, () => ({ cwd: path.join(h.root, 'home') })),
  launchCase('Ask Conductor with its opening question', () => { h.bin = NATIVE(); readingInHand() }, () => ({ isAsk: true, askPrompt: 'How do I add a machine?' })),
  launchCase('an opening question on a launch that is not Ask Conductor\'s', () => { h.bin = NATIVE(); readingInHand() }, () => ({ askPrompt: 'ignored' })),
  launchCase('Ask Conductor carries no extra arguments', () => { h.bin = NATIVE(); readingInHand() }, () => ({ isAsk: true, extraArgs: '--verbose' })),
  launchCase('classic copy and paste off', () => { h.bin = NATIVE(); readingInHand(); h.settings = { classicTerminalCopyPaste: false } }),
  launchCase('clickable questions on', () => { h.bin = NATIVE(); readingInHand(); h.settings = { clickableQuestions: true } }),
  launchCase('background tasks left on', () => { h.bin = NATIVE(); readingInHand(); h.settings = { disableBackgroundTasks: false } }),
  launchCase('all three flags at their other settings, on the PowerShell line', () => { h.bin = NPM(); h.settings = { classicTerminalCopyPaste: false, clickableQuestions: true, disableBackgroundTasks: false } }),
  launchCase('the dark and the light theme tell Claude Code its colours', () => { h.bin = NPM(); h.settings = { theme: 'light' } }),
  launchCase('the hooks gateway on and listening, the built-in tools on and served', () => { h.bin = NATIVE(); readingInHand(); h.gateway = true; h.mcpPort = 4747; h.toolsOn = true }),
  launchCase('the hooks gateway on, the status line off, workflows off', () => { h.bin = NATIVE(); readingInHand(); h.gateway = true; h.settings = { statusLineEnabled: false, disableClaudeWorkflows: true } }),
  launchCase('the per-session settings file not written: no --settings', () => { h.bin = NATIVE(); readingInHand(); h.gateway = true; h.settingsFileOk = false }),
  launchCase('the per-session tool config not written: no --mcp-config', () => { h.bin = NATIVE(); readingInHand(); h.mcpFileOk = false }),
  launchCase('held by the session helper', () => { h.bin = NPM(); h.held = true; h.gateway = true }),
  launchCase('a named account, set up here: its home, its identity, its gate', () => { h.bin = NATIVE(); readingInHand(); withAccount(); h.gateway = true }, () => ({ profileId: 'prof-1' }), 'kill', 600),
  launchCase('a named account that is not set up here: refused, nothing started', () => { h.bin = NATIVE(); readingInHand() }, () => ({ profileId: 'prof-gone' })),
  launchCase('a named account that is inactive: refused, nothing started', () => { h.bin = NATIVE(); readingInHand(); withAccount(); h.inactive = true }, () => ({ profileId: 'prof-1' })),
  launchCase('a sign-in tab on a named account: Claude Code started by the shell line', () => { h.bin = NATIVE(); readingInHand(); withAccount() }, () => ({ shellOnly: true, localAccountSignIn: true, profileId: 'prof-1' }), 'kill', 600),
  launchCase('a sign-in tab that names no account: refused', () => { h.bin = NATIVE(); readingInHand() }, () => ({ shellOnly: true, localAccountSignIn: true })),
  launchCase('a plain terminal tab', () => { h.bin = NATIVE() }, () => ({ shellOnly: true })),
  launchCase('the agent templates too long for the direct start: refused, what it set up taken back', () => { h.bin = NATIVE(); readingInHand(); h.gateway = true }, () => ({ agentsConfig: [{ name: 'big', description: 'd', prompt: 'x'.repeat(40_000) }] })),
  launchCase('its own exit (natural end)', () => { h.bin = NATIVE(); readingInHand(); h.gateway = true }, () => ({}), 'exit'),
  {
    name: 'a Restart: the tab\'s earlier run replaced, the conversation it was on kept',
    run: async () => {
      h.bin = NPM()
      spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: project() } as never)
      await tick(450)
      snapshot()
      spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: project() } as never)
      await tick(450)
      rec('review registration', reviewReading())
      const launched = snapshot()
      killPty(SID)
      await tick(20)
      rec('review registration', reviewReading())
      return { launched, unbound: snapshot() }
    },
  },
]

const RECORD = path.join(__dirname, '..', '..', 'fixtures', 'claude-local-launch-characterisation.json')
const recording = process.env.CCC_RECORD_CLAUDE_LAUNCH === '1'
const recorded = recording ? {} : (JSON.parse(fs.readFileSync(RECORD, 'utf8')) as Record<string, unknown>)
const produced: Record<string, unknown> = {}

beforeEach(() => {
  try { killPty(SID) } catch { /* nothing running */ }
  for (const exit of h.exits.splice(0)) exit()
  SID = `cc${String(++caseNumber).padStart(22, '0')}`
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'claude-launch-char-')))
  madeRoots.push(h.root)
  h.resources = path.join(h.root, 'resources')
  for (const d of ['resources', FOLDER_NAME, 'elsewhere', 'bin', 'npm', 'plugin dir', 'sessions', 'home']) fs.mkdirSync(path.join(h.root, d), { recursive: true })
  // The user's home is the test's own, so no settings file of the machine's is read.
  process.env.USERPROFILE = path.join(h.root, 'home')
  process.env.HOME = path.join(h.root, 'home')
  Object.assign(h, { held: false, gateway: false, mcpPort: 0, toolsOn: false, settings: {}, bin: '', ptyCount: 0, settingsFileOk: true, mcpFileOk: true, profileKnown: false, inactive: false })
  _configureLoginEnvForTest(null)
  _setProfileReadingForTest(null)
  register()
  h.journal.length = 0
})
const madeRoots: string[] = []
const realHome = { USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME }
afterAll(() => {
  // TEST CLEANUP GUARD: only this test's own folders directly under the temp folder.
  for (const root of madeRoots) {
    if (path.basename(root).startsWith('claude-launch-char-') && path.dirname(root) === fs.realpathSync.native(os.tmpdir())) fs.rmSync(root, { recursive: true, force: true })
  }
  if (realHome.USERPROFILE === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = realHome.USERPROFILE
  if (realHome.HOME === undefined) delete process.env.HOME; else process.env.HOME = realHome.HOME
  _resetProviderRegistryForTest()
  _configureLoginEnvForTest(null)
  if (recording) fs.writeFileSync(RECORD, JSON.stringify(produced, null, 2) + '\n')
})

describe.skipIf(process.platform !== 'win32')('a local Claude Code launch, its account checks, its files and its unbind: as recorded before its body left the PTY manager', () => {
  for (const c of cases) {
    it(`launch: ${c.name}`, async () => {
      const got = await c.run()
      if (recording) { produced[`launch: ${c.name}`] = got; return }
      expect(got, 'recorded before the move: a pure move leaves it as it was').toEqual(recorded[`launch: ${c.name}`])
    })
  }
  it('the record holds exactly these cases', () => {
    if (recording) return
    expect(Object.keys(recorded).sort()).toEqual(cases.map((c) => `launch: ${c.name}`).sort())
  })
  // Not a case of the record (the record is what the launch did before its start moved; the manager had no group to ask then):
  // a Claude Code package with no local launch group is no way to start it, and the manager says so itself.
  it('a Claude Code package that has no local launch group is refused with the manager\'s own sentence, and nothing is started', async () => {
    if (recording) return
    h.bin = NATIVE(); readingInHand()
    register({ localLaunch: undefined })
    let threw = ''
    try { spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: project() } as never) } catch (e) { threw = (e as Error).message }
    await tick(50)
    expect(threw).toMatch(/is not one this app can start\. Nothing was started\./)
    expect(h.journal.filter(([what]) => what === 'spawn' || what === 'spawn args')).toEqual([])
  })
})
