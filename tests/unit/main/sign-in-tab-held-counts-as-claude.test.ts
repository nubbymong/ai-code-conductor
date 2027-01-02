/**
 * A sign-in tab on this computer is a Claude
 * launch: the app starts Claude Code in it. So it counts as Claude Code in
 * use while it waits and while it runs, and switching Claude Code off is
 * refused all that time. While pty:spawn holds it as a prepared spawn (here,
 * for the start's Claude Code lookup) it counts as a Claude session about to
 * start, as it does while pty-manager holds it for the project check. It used
 * to be held with no provider in pty:spawn and with Claude in pty-manager, so
 * the same tab followed two in-use rules, one per wait. And once its PTY is
 * open it counts for as long as the PTY is (pty-manager's `signInProvider` mark): its
 * PTY is a terminal's, with no agent, so it used to stop counting just as
 * Claude Code started in it, and a switch-off was then accepted.
 *
 * A terminal tab starts no provider, so a terminal tab is not counted, held
 * or running. The Claude Code lookup never holds a terminal tab (it holds
 * only a Claude launch); the hold a terminal tab does get is the look for
 * gsudo of an elevated one on Windows, so that is the one used for it.
 *
 * The REAL pty:spawn and pty:kill handlers and the REAL pty-manager
 * (beginSpawnPreparation, the shell-only spawn, countUnleasedAgentSessions).
 * The looks are stand-ins the test answers. The cases about a held tab close
 * it while it is still held, so nothing reaches node-pty. The cases about a
 * running tab let it reach node-pty, which is faked and only records: the
 * project check answers clean, the account's folder steps and its launch
 * environment are stood in, and no Claude Code is started.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest'
import * as os from 'os'
import * as path from 'path'
import * as fs from 'fs'

const h = vi.hoisted(() => ({
  ptys: 0,
  /** What was typed into the fake PTYs. */
  writes: [] as string[],
  handlers: new Map<string, (...a: any[]) => any>(),
  listeners: new Map<string, (...a: any[]) => any>(),
  /** The start's Claude Code lookup: pending until the test opens it. */
  lookupPending: false,
  lookupSettled: Promise.resolve() as Promise<void>,
  openLookup: () => {},
  /** The look for gsudo: no answer kept, ended when the test ends it. */
  gsudoEnds: Promise.resolve(true) as Promise<boolean>,
  endGsudo: () => {},
  profileDir: '' as string,
  resDir: '' as string,
}))

vi.mock('node-pty', () => ({
  spawn: () => {
    h.ptys++
    return {
      pid: 1, cols: 80, rows: 24, process: 'x',
      onData: () => ({ dispose: () => {} }), onExit: () => ({ dispose: () => {} }),
      write: (d: string) => { h.writes.push(String(d)) }, resize: () => {}, kill: () => {}, pause: () => {}, resume: () => {}, clear: () => {},
    }
  },
}))
vi.mock('../../../src/main/ipc/setup-handlers', () => {
  const nodeFs = require('node:fs') as typeof import('node:fs')
  const nodeOs = require('node:os') as typeof import('node:os')
  const nodePath = require('node:path') as typeof import('node:path')
  const dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'ccc-signin-held-res-'))
  h.resDir = dir
  return { getResourcesDirectory: () => dir, getDataDirectory: () => dir, registerSetupHandlers: () => {} }
})
vi.mock('electron', () => ({
  app: { getPath: () => '/mock/userData', getAppPath: () => process.cwd(), on: () => {}, quit: () => {} },
  ipcMain: { handle: (ch: string, fn: (...a: any[]) => any) => { h.handlers.set(ch, fn) }, on: (ch: string, fn: (...a: any[]) => any) => { h.listeners.set(ch, fn) } },
  BrowserWindow: class {},
  nativeTheme: { shouldUseDarkColors: false },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
}))
vi.mock('../../../src/main/logging/logging-service', () => ({ getLogSupervisor: () => null, getTranscriptBinder: () => null }))
vi.mock('../../../src/main/conductor-mcp-server', () => ({ getConductorMcpPort: () => 0, registerCodexReviewSession: () => {}, registerClaudeReviewSession: () => {}, unregisterCodexReviewSession: () => {}, releaseMcpSessionProvider: () => {}, disposeCodexReviewUsage: () => {} }))
// The Claude Code provider says its accounts sign in in a tab the app starts
// it in (SessionProvider.localSignInTab), which local-sign-in-tab.ts asks.
vi.mock('../../../src/main/providers', async () => (await import('../../helpers/provider-package-parts')).withProviderPackageParts(await (() => ({ providerCapability: () => ({ enabled: true }), ambientAuthVariablesForProvider: () => ['SIGN_IN_KEY'], getProvider: (id: string) => ({ buildSpawnCommand: () => ({ cmd: 'pwsh', args: [], env: {} }), resolveBinary: () => ({ cmd: 'claude', args: [] }), prepareSessionHooks: () => null, ingestSessionTelemetry: () => ({ stop: () => {} }), ...(id === 'claude' ? { localSignInTab: true } : {}) }) }))()))
await (await import('../../helpers/provider-package-parts')).loadProviderPackageParts()
vi.mock('../../../src/main/providers/claude/spawn', () => ({ resolveClaudeBinary: () => ({ cmd: 'claude', source: 'system' }), resolveHostColorScheme: () => 'dark' }))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/canvas/canvas-plugin', () => ({ ensureCanvasPlugin: () => null }))
vi.mock('../../../src/main/hooks', () => ({ getGateway: () => null, isExactBindSourceActive: () => true }))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => {} }))
vi.mock('../../../src/main/hooks/per-session-settings', () => ({ writeLocalSessionSettings: () => null, removeLocalSessionSettings: () => {}, writeLocalSessionMcpConfig: () => null, removeLocalSessionMcpConfig: () => {}, removeLocalSessionStatusUrl: () => {} }))
vi.mock('../../../src/main/claude-account-identity', () => ({ captureClaudeAccount: () => {}, clearClaudeAccount: () => {}, getAccountIdentity: () => null, pushAccountIdentity: () => {}, startWatchingAccountIdentity: () => {}, stopWatchingAccountIdentity: () => {}, getWatchedProfileId: () => null }))
vi.mock('../../../src/main/session-registry', () => ({ updateSessionMeta: () => {}, clearSessionMeta: () => {}, markPtySessionAlive: () => {}, markPtySessionGone: () => {}, isPtySessionLive: () => false }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
// The config folder is this file's own folder, never the temp folder itself:
// a running tab's spawn names it to the shell.
vi.mock('../../../src/main/config-manager', async (orig) => ({
  ...(await orig<any>()),
  readConfig: (key: string) => (key === 'configs' ? [] : {}),
  getConfigDir: () => { if (!h.resDir) throw new Error('the test folder is not made yet'); return h.resDir },
}))
// The project's settings are clean: these cases are about what counts, not the check.
vi.mock('../../../src/main/managed-launch-diagnostics', async (orig) => ({ ...(await orig<any>()), gateManagedLaunchDirs: async () => ({ status: 'clean' }) }))
vi.mock('../../../src/main/providers/account-start', () => ({ withAccountHome: (env: Record<string, string>) => ({ ...env }) }))
vi.mock('../../../src/main/account-profiles', async (orig) => {
  const nodeFs = require('node:fs') as typeof import('node:fs')
  const nodeOs = require('node:os') as typeof import('node:os')
  const nodePath = require('node:path') as typeof import('node:path')
  h.profileDir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'ccc-signin-held-prof-'))
  return {
    ...(await orig<any>()),
    isValidProfileId: () => true,
    getPrimaryProfileId: () => 'p1',
    getProfileConfigDir: () => h.profileDir,
    setupProfileLinks: () => {},
    syncPrimaryCredentialsWithGlobal: () => {},
    backupProfileHomeToCanonical: () => {},
    startProfileStepsPending: () => false,
    startProfileStepsSettled: () => Promise.resolve(),
    // No folder's permissions are checked or changed, and the launch
    // environment is the spawn's own: a running tab reaches the fake PTY.
    checkProfileCredentialFolders: () => Promise.resolve(),
  }
})
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: async () => ({ ok: true }) }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => ({ launchRefusal: () => null, remoteLaunchRefusal: () => null, localLaunchRefusal: () => null, prepareLaunch: async () => ({ ok: false, message: 'n/a' }) }) }))
vi.mock('../../../src/main/script-folders', async (orig) => ({ ...(await orig<any>()), scriptFoldersPending: () => false, awaitScriptFolders: () => Promise.resolve() }))
vi.mock('../../../src/main/providers/claude/start-lookup', () => ({
  CLAUDE_START_LOOKUP_WAIT_MS: 15_000,
  claudeStartLookupPending: () => h.lookupPending,
  awaitClaudeStartLookup: () => h.lookupSettled,
}))
vi.mock('../../../src/main/gsudo-lookup', async (orig) => ({ ...(await orig<any>()), gsudoAnswerKept: () => false, gsudoLookAnswered: () => h.gsudoEnds }))

// Nothing real may start: the process layer must be the fake above.
const nodePty = await import('node-pty')
if (!String((nodePty as any).spawn).includes('h.ptys++')) throw new Error('node-pty is not mocked: abort')
const { countUnleasedAgentSessions, isSessionLiveOrStarting, isSessionWritable, killPty } = await import('../../../src/main/pty-manager')
const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
// The app asks the session's own package what a start waits for: Claude Code's real one is registered.
;(await import('../../helpers/claude-start-members')).registerClaudeStartMembers()
const { armLaunchLookups, _resetLaunchLookupsArmedForTest } = await import('../../../src/main/launch-lookups-armed')
const { _resetConfigLaunchClaimsForTest } = await import('../../../src/main/launch-one-at-a-time')
const { buildClaudeSignInLine } = await import('../../../src/main/providers/claude/launch-command')
const { resolveCwd } = await import('../../../src/main/path-utils')
const fakeWin = { isDestroyed: () => false, webContents: { send: () => {} } }
registerPtyHandlers(() => fakeWin as never)
if (typeof h.handlers.get('pty:spawn') !== 'function') throw new Error('ipcMain was not captured: abort')

const S = 'e1d2e3f4a5b6c1d2e3f4a5b6'
const spawn = (options: Record<string, unknown>) => h.handlers.get('pty:spawn')!({}, S, { cwd: os.tmpdir(), ...options })
const closeTab = () => h.listeners.get('pty:kill')!({}, S)
const outcome = async (p: unknown): Promise<string> => {
  try {
    const r = await p as { refused?: { code?: string }; started?: boolean } | undefined
    return r?.refused?.code ?? (r?.started === false ? 'not-started' : 'started')
  } catch (e) {
    return `threw: ${(e as Error).message}`
  }
}
/** Let every promise the handler waits on, other than the look the test holds, settle. */
const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)) }
/** Wait, in real time and bounded, for something a running tab does. */
const until = async (cond: () => boolean, why: string): Promise<void> => {
  const deadline = Date.now() + 8000
  while (!cond() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 5))
  if (!cond()) throw new Error(`timed out waiting: ${why}`)
}

const PLATFORM = Object.getOwnPropertyDescriptor(process, 'platform')!
const asPlatform = (value: string): void => { Object.defineProperty(process, 'platform', { value, configurable: true }) }

beforeEach(() => {
  try { killPty(S) } catch { /* none */ }
  h.ptys = 0
  h.writes = []
  h.lookupPending = false
  h.lookupSettled = Promise.resolve()
  h.openLookup = () => {}
  h.gsudoEnds = Promise.resolve(true)
  h.endGsudo = () => {}
  _resetConfigLaunchClaimsForTest()
  _resetLaunchLookupsArmedForTest()
})
afterEach(() => {
  // A case that failed while a tab was held leaves nothing waiting.
  h.openLookup()
  h.endGsudo()
  try { killPty(S) } catch { /* none */ }
  Object.defineProperty(process, 'platform', PLATFORM)
  _resetLaunchLookupsArmedForTest()
})
// The folders this file made go with it: only a path of its own prefix, directly under the temp folder.
afterAll(() => {
  for (const [dir, prefix] of [[h.resDir, 'ccc-signin-held-res-'], [h.profileDir, 'ccc-signin-held-prof-']] as const) {
    if (!dir) continue
    if (path.basename(dir).startsWith(prefix) && path.resolve(path.dirname(dir)) === path.resolve(os.tmpdir())) {
      try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* best effort */ }
    }
  }
})

function holdTheLookup(): void {
  h.lookupPending = true
  h.lookupSettled = new Promise<void>((resolve) => { h.openLookup = () => { h.lookupPending = false; resolve() } })
}
function holdTheGsudoLook(): void {
  h.gsudoEnds = new Promise<boolean>((resolve) => { h.endGsudo = () => resolve(true) })
}

describe('a sign-in tab held for the Claude Code lookup counts as a Claude session about to start', () => {
  // Mutation to prove this can fail: hand beginSpawnPreparation the old
  // `options?.shellOnly ? null : (options?.provider ?? 'claude')`; the sign-in
  // tab is then held with no provider and counts 0.
  it.each([
    ['a sign-in tab on this computer (useAddAccount, useReauthAccount)', { shellOnly: true, provider: 'claude', localAccountSignIn: true, profileId: 'p1' }],
    ['a Claude tab, as before', { profileId: 'p1' }],
  ])('%s: counted for Claude Code while it waits, never for Codex, and not once it is closed', async (_which, options) => {
    holdTheLookup()
    const started = outcome(spawn(options))
    await settle()
    expect(isSessionLiveOrStarting(S), 'held as a prepared spawn').toBe(true)
    expect(countUnleasedAgentSessions('claude')).toBe(1)
    expect(countUnleasedAgentSessions('codex')).toBe(0)
    closeTab()
    expect(countUnleasedAgentSessions('claude')).toBe(0)
    h.openLookup()
    expect(await started).toBe('not-started')
    expect(h.ptys).toBe(0)
  })
})

describe('a sign-in tab counts as Claude Code in use for as long as its PTY is open', () => {
  // Mutations to prove this can fail: register the sign-in tab's PTY without
  // its `signInProvider` mark (it then counts 0 once Claude Code runs in it); count
  // the mark whatever provider is asked about (it then counts for Codex too);
  // or mark every shell-only PTY (a plain terminal tab then counts as Claude
  // Code while it runs).
  it.each([
    ['a sign-in tab on this computer (useAddAccount, useReauthAccount)', 1, { shellOnly: true, provider: 'claude', localAccountSignIn: true, profileId: 'p1' }],
    ['a plain terminal tab of the same account', 0, { shellOnly: true, provider: 'claude', profileId: 'p1' }],
  ] as const)('%s: counts %i for Claude Code while it waits and while it runs, 0 for Codex, and 0 once it is closed', async (which, claude, options) => {
    const signIn = which.startsWith('a sign-in tab')
    holdTheLookup()
    const started = outcome(spawn({ ...options, cwd: h.resDir }))
    await settle()
    // A sign-in tab waits here, held for the lookup; a plain terminal tab is
    // never held for it, so it is through the project check or past it.
    expect(countUnleasedAgentSessions('claude'), 'before the lookup answers').toBe(claude)
    expect(countUnleasedAgentSessions('codex'), 'before the lookup answers').toBe(0)
    // The lookup answers: the tab goes on through the project check to its PTY.
    h.openLookup()
    expect(await started).toBe('started')
    await until(() => isSessionWritable(S), 'the tab to reach its PTY')
    // Its launch write, 300 ms after the shell starts: a sign-in tab types
    // Claude Code's line, so Claude Code runs in it from here on.
    await new Promise((r) => setTimeout(r, 450))
    expect(h.ptys).toBe(1)
    const signInLine = buildClaudeSignInLine({ platform: process.platform === 'win32' ? 'win32' : 'posix', cwd: resolveCwd(h.resDir), claudeBin: 'claude', leftOutFromEnv: signIn }) + '\r'
    expect(h.writes.includes(signInLine), 'the Claude Code line was typed').toBe(signIn)
    expect(isSessionLiveOrStarting(S)).toBe(true)
    expect(countUnleasedAgentSessions('claude'), 'while it runs').toBe(claude)
    expect(countUnleasedAgentSessions('codex'), 'while it runs').toBe(0)
    closeTab()
    expect(isSessionWritable(S), 'closed').toBe(false)
    expect(countUnleasedAgentSessions('claude'), 'once it is closed').toBe(0)
    expect(countUnleasedAgentSessions('codex'), 'once it is closed').toBe(0)
  })
})

describe('a terminal tab held as a prepared spawn is not counted: it starts no provider', () => {
  // Mutation to prove this can fail: hand beginSpawnPreparation the provider
  // the spawn names whatever the tab is (`options?.provider ?? 'claude'`);
  // a held terminal tab then counts as a Claude session.
  it.each([
    ['an elevated terminal tab', { shellOnly: true, provider: 'claude', elevated: true }],
    ['the sign-in mark on an elevated terminal tab (no sign-in tab: Claude Code never starts elevated)', { shellOnly: true, provider: 'claude', localAccountSignIn: true, profileId: 'p1', elevated: true }],
  ])('%s, held on Windows for the look for gsudo, while the Claude Code lookup is pending too', async (_which, options) => {
    asPlatform('win32')
    armLaunchLookups()
    holdTheLookup()
    holdTheGsudoLook()
    const started = outcome(spawn(options))
    await settle()
    expect(isSessionLiveOrStarting(S), 'held as a prepared spawn').toBe(true)
    expect(countUnleasedAgentSessions('claude')).toBe(0)
    expect(countUnleasedAgentSessions('codex')).toBe(0)
    closeTab()
    h.endGsudo()
    h.openLookup()
    expect(await started).toBe('not-started')
    expect(h.ptys).toBe(0)
  })
})
