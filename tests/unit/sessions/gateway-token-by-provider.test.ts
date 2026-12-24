/**
 * S2.7.3 (the harness contract), the gateway token by provider id: pins written on the base before any source line.
 * Whose lifecycle keeps the mark of a tab's hook-gateway token, read by the tab's id (the launch bindings' holder
 * question, and each registered provider's own answer) at each moment a token is minted, written again or dropped:
 * the second provider's launch through its hook file; its kept session's hook file written again at a take-over; a
 * Claude Code launch on a tab that launch held before; a Claude Code launch, then the second provider's; the token
 * dropped (the process's end, a launch that carries no hook, a failed start). Green on the base and unchanged by the
 * step that tells each lifecycle the minting provider's id in place of the core's one flag: no answer may change.
 *
 * Drives the REAL spawnPty with node-pty, the providers and the rest of main mocked (the stack of
 * tests/unit/sessions/provider-facts-pins.test.ts); nothing is started. Names no provider by its word (the WP1
 * gate): the second provider is the one PROVIDER_IDS lists after the default, and the names the launch bindings spell
 * with its word are built from its id.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import * as os from 'os'
import * as path from 'path'

interface FakePty { cmd: string; exit: Array<(e: { exitCode: number }) => void>; kill: ReturnType<typeof vi.fn> }
const TOKEN = '0f8b6a2c-1d3e-4f50-9a61-7b2c3d4e5f60'
/** The second provider's id, and its word as the launch bindings' names spell it. */
const W = await vi.hoisted(async () => {
  const { PROVIDER_IDS, DEFAULT_PROVIDER_ID } = await import('../../../src/shared/providers')
  const id = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
  return { id, Cap: id.charAt(0).toUpperCase() + id.slice(1) }
})
const h = vi.hoisted(() => ({
  ptys: [] as FakePty[],
  registered: [] as string[],
  unregistered: [] as string[],
  rewrites: [] as string[],
  hooksInstalled: true,
  failBuild: false,
  rewriteFails: false,
}))

vi.mock('node-pty', () => ({
  spawn: (cmd: string) => {
    const p: FakePty = { cmd, exit: [], kill: vi.fn() }
    h.ptys.push(p)
    return {
      pid: 7_100_000 + h.ptys.length,
      process: cmd,
      onData: () => ({ dispose: () => {} }),
      onExit: (cb: (e: { exitCode: number }) => void) => { p.exit.push(cb); return { dispose: () => {} } },
      write: () => {},
      resize: () => {},
      kill: p.kill,
    }
  },
}))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => os.tmpdir(), getDataDirectory: () => os.tmpdir(), registerSetupHandlers: () => {}, writeCliSetupPty: () => {} }))
vi.mock('electron', () => ({
  app: { getPath: () => '/mock/userData', getAppPath: () => process.cwd(), on: () => {}, quit: () => {} },
  ipcMain: { handle: () => {}, on: () => {} },
  BrowserWindow: class {},
  nativeTheme: { shouldUseDarkColors: false },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
}))
// [host] The real logger keeps its log inside the test's own folder (tests/helpers/test-data-dir.ts).
await vi.hoisted(async () => (await import('../../helpers/test-data-dir')).useTestDataDirectory())
vi.mock('../../../src/main/logging/logging-service', () => ({ getLogSupervisor: () => null, getTranscriptBinder: () => null }))
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>()
  const stub: Record<string, unknown> = { getConductorMcpPort: () => 0, issueMcpSessionToken: () => 'tok', registerClaudeReviewSession: () => {}, releaseMcpSessionProvider: () => {}, recordHeldToolSession: () => {} }
  for (const name of Object.keys(real)) if (/^(register|unregister)\w*ReviewSession$|^dispose\w*ReviewUsage$/.test(name)) stub[name] = () => {}
  return stub
})
vi.mock('../../../src/main/providers', async () => (await import('../../helpers/provider-package-parts')).withProviderPackageParts(await (() => ({
  providerCapability: () => ({ enabled: true }),
  getProvider: (id: string) => ({
    resolveBinary: () => ({ cmd: 'claude', source: 'system' }),
    buildSpawnCommand: (opts: Record<string, any>) => {
      if (opts.provider !== W.id) return { cmd: 'pwsh', args: [], env: {} }
      if (h.failBuild) throw new Error('build failed')
      const hooks = opts[`${W.id}Hooks`]
      return { cmd: opts.realmLaunch.executable, args: [], env: { ...opts.realmLaunch.env }, hooksInstalled: !!hooks && h.hooksInstalled }
    },
    ...(id === W.id ? {
      prepareSessionHooks: (sid: string) => ({ hookFile: `/tmp/second-hooks/${sid}/hook.json`, dispose: () => {} }),
      rewriteSessionHooks: (dir: string, sid: string) => {
        if (h.rewriteFails) return null
        h.rewrites.push(sid)
        return { hookFile: `${dir}/hook.json`, dispose: () => {} }
      },
      removeSessionHookFolder: () => {},
      removeSessionPickFolder: () => {},
    } : {}),
    ingestSessionTelemetry: () => ({ stop: vi.fn(), noteExactRollout: vi.fn(() => null) }),
  }),
}))()))
await (await import('../../helpers/provider-package-parts')).loadProviderPackageParts()
vi.mock('../../../src/main/providers/claude/spawn', () => ({ resolveClaudeBinary: () => ({ cmd: 'claude', source: 'system' }), resolveHostColorScheme: () => 'dark' }))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/canvas/canvas-plugin', () => ({ ensureCanvasPlugin: () => null }))
vi.mock('../../../src/main/hooks', () => ({
  getGateway: () => ({
    status: () => ({ enabled: true, listening: true, port: 51234 }),
    registerSession: (sid: string) => { h.registered.push(sid); return TOKEN },
    unregisterSession: (sid: string) => { h.unregistered.push(sid) },
  }),
  isExactBindSourceActive: () => true,
}))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => true }))
vi.mock('../../../src/main/hooks/per-session-settings', () => ({
  writeLocalSessionSettings: () => '/nonexistent/settings.json',
  removeLocalSessionSettings: () => {},
  writeLocalSessionMcpConfig: () => '/nonexistent/mcp.json',
  removeLocalSessionMcpConfig: () => {},
  removeLocalSessionStatusUrl: () => {},
}))
vi.mock('../../../src/main/claude-account-identity', () => ({
  captureClaudeAccount: () => {}, clearClaudeAccount: () => {}, getAccountIdentity: () => null, pushAccountIdentity: () => {},
  startWatchingAccountIdentity: () => {}, stopWatchingAccountIdentity: () => {}, getWatchedProfileId: () => null,
}))
vi.mock('../../../src/main/session-registry', () => ({ updateSessionMeta: () => {}, clearSessionMeta: () => {}, markPtySessionAlive: () => {}, markPtySessionGone: () => {}, getSessionMeta: () => undefined }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/watchdog/watchdog-manager', () => ({ getWatchdogManager: () => ({ startWatchdog: () => {}, stopWatchdog: () => {}, feedData: () => {}, noteRedrawTrigger: () => {}, noteResize: () => {} }) }))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: () => ({}),
  getConfigDir: () => os.tmpdir(),
}))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  isValidProfileId: () => false,
  getPrimaryProfileId: () => null,
  getProfileConfigDir: () => path.join(os.tmpdir(), 'ccc-no-such-profile'),
  setupProfileLinks: () => {},
  syncPrimaryCredentialsWithGlobal: () => {},
  backupProfileHomeToCanonical: () => {},
}))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: async () => ({ ok: true }) }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => null }))

const { spawnPty, killPty } = await import('../../../src/main/pty-manager')
const bindings = (await import('../../../src/main/sessions/launch-bindings')) as unknown as Record<string, unknown>
const { setKeptTakeOver } = await import('../../../src/main/sessions/kept-launches')
const registry = await import('../../../src/main/providers')
const { PROVIDER_IDS } = await import('../../../src/shared/providers')

/** The launch bindings' holder question: whether the second provider's launch's token is the session's latest. */
const holds = bindings[`holds${W.Cap}GatewayToken`] as (sid: string) => boolean
/** Each registered provider's own answer, in PROVIDER_IDS' order: true, false, or none (a lifecycle that keeps no mark). */
const byProvider = (sid: string): Array<boolean | 'none'> => PROVIDER_IDS.map((id) => {
  const answer = registry.tryGetProvider(id)?.lifecycle?.holdsGatewayToken?.(sid)
  return answer === undefined ? 'none' : answer
})
/** The answers by moment: the holder question, then each provider's own. */
const answers = (sid: string) => ({ holds: holds(sid), byProvider: byProvider(sid) })
const HELD = { holds: true, byProvider: PROVIDER_IDS.map((id) => (id === W.id ? true : 'none')) }
const NOT_HELD = { holds: false, byProvider: PROVIDER_IDS.map((id) => (id === W.id ? false : 'none')) }

const fakeWin = { isDestroyed: () => false, webContents: { send: () => {} } } as unknown as Parameters<typeof spawnPty>[0]
let seq = 0
const fresh = (): string => `gt${String(++seq).padStart(22, '0')}`
function launch(tag: string) {
  const lease = { release: vi.fn(), accountId: `acct-${tag}` }
  return { lease, executable: `/proven/${tag}/agent`, env: { PATH: '/usr/bin' }, sessionsDir: `/res/realms/${tag}/sessions` }
}
/** A launch of the second provider on tab `sid`. */
const start = (sid: string, l = launch('a')) => {
  spawnPty(fakeWin, sid, { cwd: os.tmpdir(), provider: W.id, [`${W.id}Options`]: { permissionsPreset: 'read-only' }, [`${W.id}Launch`]: l } as never)
  return l
}
/** A Claude Code launch on tab `sid` (a session that names no provider starts it). */
const startDefault = (sid: string) => spawnPty(fakeWin, sid, { cwd: os.tmpdir() } as never)
const exitLast = () => { const p = h.ptys.at(-1)!; for (const cb of [...p.exit]) cb({ exitCode: 0 }) }

/** The session helper keeps a session of the second provider for tab `sid`, on account `acct-a`, with its hook folder. */
function keepFor(sid: string): void {
  setKeptTakeOver((asked, _provider, size, account) => {
    if (asked !== sid || (account !== undefined && account !== 'acct-a')) return null
    const exit: Array<(e: { exitCode: number }) => void> = []
    const pty = {
      pid: 7_199_999, cols: size.cols, rows: size.rows, process: 'agent', handleFlowControl: false,
      onData: () => ({ dispose: () => {} }),
      onExit: (cb: (e: { exitCode: number }) => void) => { exit.push(cb); return { dispose: () => {} } },
      write: () => {}, resize: () => {}, clear: () => {}, pause: () => {}, resume: () => {}, kill: () => {},
    }
    h.ptys.push({ cmd: 'kept', exit, kill: vi.fn() })
    return { pty: pty as never, kept: { conversation: null, account: 'acct-a', hookFolder: `/res/kept-hooks/${sid}`, folder: os.tmpdir(), at: 0 } }
  })
}

beforeEach(() => {
  setKeptTakeOver(null)
  h.ptys = []; h.registered = []; h.unregistered = []; h.rewrites = []
  h.hooksInstalled = true; h.failBuild = false; h.rewriteFails = false
})

describe('the second provider\'s launch through its hook file', () => {
  it('held from the mint, through the kill, until its process ends', () => {
    const sid = fresh()
    expect(answers(sid), 'before any launch').toEqual(NOT_HELD)
    start(sid)
    expect(h.registered).toEqual([sid])
    expect(answers(sid), 'its launch minted it through the hook file').toEqual(HELD)
    killPty(sid)
    expect(answers(sid), 'the kill leaves the mark until the process ends').toEqual(HELD)
    exitLast()
    expect(answers(sid), 'its process ended: the token went').toEqual(NOT_HELD)
    expect(h.unregistered).toContain(sid)
  })

  it('a launch that carries no hook: its token goes at once, never held after the launch', () => {
    h.hooksInstalled = false
    const sid = fresh()
    start(sid)
    expect(h.registered).toEqual([sid])
    expect(h.unregistered).toEqual([sid])
    expect(answers(sid)).toEqual(NOT_HELD)
  })

  it('a failed start gives its token back: not held', () => {
    h.failBuild = true
    const sid = fresh()
    expect(() => start(sid)).toThrow(/build failed/)
    expect(h.unregistered).toEqual([sid])
    expect(answers(sid)).toEqual(NOT_HELD)
  })
})

describe('whose launch holds the token (#855: its package names the tool it asks the user by)', () => {
  it('the launching provider while it is held, none before and after', () => {
    const tokenProvider = bindings.gatewayTokenProvider as (sid: string) => string | null
    const sid = fresh()
    expect(tokenProvider(sid)).toBeNull()
    start(sid)
    expect(tokenProvider(sid)).toBe(W.id)
    killPty(sid)
    exitLast()
    expect(tokenProvider(sid)).toBeNull()
  })
})

describe('a kept session\'s hook file written again at its take-over', () => {
  it('written again with a token minted for the take-over: held', () => {
    const sid = fresh()
    keepFor(sid)
    start(sid)
    expect(h.rewrites, 'the take-over wrote the kept file again').toEqual([sid])
    expect(h.registered).toEqual([sid])
    expect(answers(sid)).toEqual(HELD)
  })

  it('not written again: the token minted for it goes, not held', () => {
    h.rewriteFails = true
    const sid = fresh()
    keepFor(sid)
    start(sid)
    expect(h.rewrites).toEqual([])
    expect(h.registered).toEqual([sid])
    expect(h.unregistered).toEqual([sid])
    expect(answers(sid)).toEqual(NOT_HELD)
  })
})

describe('a tab that changes provider', () => {
  it('a Claude Code launch on a tab the second provider\'s launch held before: its own token replaces the mark', () => {
    const sid = fresh()
    start(sid)
    killPty(sid)
    expect(answers(sid), 'killed, not yet ended: still held').toEqual(HELD)
    startDefault(sid)
    expect(h.registered, 'the Claude Code launch minted a token of its own').toEqual([sid, sid])
    expect(answers(sid)).toEqual(NOT_HELD)
  })

  it('a Claude Code launch, then the second provider\'s on the same tab: held again', () => {
    const sid = fresh()
    startDefault(sid)
    expect(h.registered).toEqual([sid])
    expect(answers(sid), 'a Claude Code launch\'s token').toEqual(NOT_HELD)
    killPty(sid)
    exitLast()
    start(sid)
    expect(answers(sid)).toEqual(HELD)
  })

  it('the second provider\'s launch, ended, then a Claude Code launch: not held at any moment after the end', () => {
    const sid = fresh()
    start(sid)
    killPty(sid)
    exitLast()
    expect(answers(sid)).toEqual(NOT_HELD)
    startDefault(sid)
    expect(answers(sid)).toEqual(NOT_HELD)
  })
})
