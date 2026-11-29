/**
 * A sign-in tab on this computer (nubbymong/aicc_planning#458) is a Claude
 * launch: the app starts Claude Code in it. So while pty:spawn holds it as a
 * prepared spawn (here, for the start's Claude Code lookup), it counts as a
 * Claude session about to start, and switching Claude Code off is refused
 * then, as it is while pty-manager holds the same tab for the project check.
 * It used to be held with no provider in pty:spawn and with Claude in
 * pty-manager, so the same tab followed two in-use rules, one per wait.
 *
 * A terminal tab starts no provider, so a terminal tab held as a prepared
 * spawn is not counted. The Claude Code lookup never holds a terminal tab (it
 * holds only a Claude launch); the hold a terminal tab does get is the look
 * for gsudo of an elevated one on Windows, so that is the one used for it.
 *
 * The REAL pty:spawn and pty:kill handlers and the REAL pty-manager
 * (beginSpawnPreparation, countUnleasedAgentSessions). The looks are stand-ins
 * the test answers, and every case closes its tab while it is still held, so
 * nothing reaches node-pty, which is faked anyway.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest'
import * as os from 'os'
import * as path from 'path'
import * as fs from 'fs'

const h = vi.hoisted(() => ({
  ptys: 0,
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
    return { pid: 1, process: 'x', onData: () => ({ dispose: () => {} }), onExit: () => ({ dispose: () => {} }), write: () => {}, resize: () => {}, kill: () => {} }
  },
}))
vi.mock('../../../src/main/ipc/setup-handlers', () => {
  const nodeFs = require('node:fs') as typeof import('node:fs')
  const nodeOs = require('node:os') as typeof import('node:os')
  const nodePath = require('node:path') as typeof import('node:path')
  const dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'ccc-signin-held-res-'))
  h.resDir = dir
  return { getResourcesDirectory: () => dir, getDataDirectory: () => dir, registerSetupHandlers: () => {}, writeCliSetupPty: () => {} }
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
vi.mock('../../../src/main/providers', async () => (await import('../../helpers/provider-package-parts')).withProviderPackageParts(await (() => ({ providerCapability: () => ({ enabled: true }), getProvider: () => ({ buildSpawnCommand: () => ({ cmd: 'pwsh', args: [], env: {} }), prepareSessionHooks: () => null, ingestSessionTelemetry: () => ({ stop: () => {} }) }) }))()))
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
vi.mock('../../../src/main/config-manager', async (orig) => ({ ...(await orig<any>()), readConfig: (key: string) => (key === 'configs' ? [] : {}), getConfigDir: () => os.tmpdir() }))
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
    withProfileHome: () => { throw new Error('never reached: every tab here is closed while it is held') },
  }
})
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: async () => ({ ok: true }) }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => ({ launchRefusal: () => null, remoteLaunchRefusal: () => null, localLaunchRefusal: () => null, prepareLaunch: async () => ({ ok: false, message: 'n/a' }) }) }))
vi.mock('../../../src/main/script-folders', async (orig) => ({ ...(await orig<any>()), scriptFoldersPending: () => false, awaitScriptFolders: () => Promise.resolve() }))
vi.mock('../../../src/main/claude-start-lookup', () => ({
  CLAUDE_START_LOOKUP_WAIT_MS: 15_000,
  claudeStartLookupPending: () => h.lookupPending,
  awaitClaudeStartLookup: () => h.lookupSettled,
}))
vi.mock('../../../src/main/gsudo-lookup', async (orig) => ({ ...(await orig<any>()), gsudoAnswerKept: () => false, gsudoLookAnswered: () => h.gsudoEnds }))

// Nothing real may start: the process layer must be the fake above.
const nodePty = await import('node-pty')
if (!String((nodePty as any).spawn).includes('h.ptys++')) throw new Error('node-pty is not mocked: abort')
const { countUnleasedAgentSessions, isSessionLiveOrStarting, killPty } = await import('../../../src/main/pty-manager')
const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const { armLaunchLookups, _resetLaunchLookupsArmedForTest } = await import('../../../src/main/launch-lookups-armed')
const { _resetConfigLaunchClaimsForTest } = await import('../../../src/main/launch-one-at-a-time')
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

const PLATFORM = Object.getOwnPropertyDescriptor(process, 'platform')!
const asPlatform = (value: string): void => { Object.defineProperty(process, 'platform', { value, configurable: true }) }

beforeEach(() => {
  try { killPty(S) } catch { /* none */ }
  h.ptys = 0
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
