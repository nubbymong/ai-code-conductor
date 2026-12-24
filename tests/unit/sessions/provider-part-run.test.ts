/**
 * S2.7 PR 1: the second provider's run part, and the agreement of the run's
 * agent, the record's launch provider and the part's id (after an adoption,
 * after a take-over). Red on the base (it has no part); green after S2.7.1.
 * The pins (provider-facts-pins.test.ts) hold the facts' answers unchanged;
 * this file holds where the part lives and when it goes.
 *
 * The pins' stack: the REAL spawnPty with node-pty, the providers and the rest
 * of main mocked; nothing is started. Names no provider by its word (the WP1
 * gate): the second provider is the one PROVIDER_IDS lists after the default.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import * as os from 'os'
import * as path from 'path'

interface FakePty { cmd: string; exit: Array<(e: { exitCode: number }) => void>; kill: ReturnType<typeof vi.fn> }
interface FakeSource { sid: string; opts: Record<string, any>; stop: ReturnType<typeof vi.fn>; noteExactRollout: ReturnType<typeof vi.fn>; recheckShared: ReturnType<typeof vi.fn> }
const TOKEN = '0f8b6a2c-1d3e-4f50-9a61-7b2c3d4e5f60'
/** The second provider's id, and its word as pty-manager.ts's names spell it. */
const W = await vi.hoisted(async () => {
  const { PROVIDER_IDS, DEFAULT_PROVIDER_ID } = await import('../../../src/shared/providers')
  const id = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
  return { id, other: DEFAULT_PROVIDER_ID, Cap: id.charAt(0).toUpperCase() + id.slice(1), UP: id.toUpperCase() }
})
const h = vi.hoisted(() => ({
  ptys: [] as FakePty[],
  built: [] as Array<Record<string, unknown>>,
  sources: [] as FakeSource[],
  registered: [] as string[],
  unregistered: [] as string[],
  disposed: [] as string[],
  hooksInstalled: true,
  exactResult: null as null | { id: string; cwd: string },
  failBuild: false,
  failSpawn: false,
  failReview: false,
  warns: [] as string[],
  claudeSinks: [] as string[],
  removedFolders: [] as string[],
  /** Called inside the PTY's spawn: after the launch made its part, before the adoption. */
  midStart: null as null | (() => void),
}))

vi.mock('node-pty', () => ({
  spawn: (cmd: string) => {
    if (h.failSpawn) throw new Error('File not found: ' + cmd)
    h.midStart?.()
    const p: FakePty = { cmd, exit: [], kill: vi.fn() }
    h.ptys.push(p)
    return {
      pid: 7_000_000 + h.ptys.length,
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
vi.mock('../../../src/main/debug-logger', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/debug-logger')>()),
  logWarn: (...a: unknown[]) => { h.warns.push(a.map(String).join(' ')) },
}))
// [host] The real logger kept above keeps its log inside the test's own folder (tests/helpers/test-data-dir.ts).
const TEST_DATA = await vi.hoisted(async () => (await import('../../helpers/test-data-dir')).useTestDataDirectory())
vi.mock('../../../src/main/logging/logging-service', () => ({ getLogSupervisor: () => null, getTranscriptBinder: () => null }))
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>()
  const stub: Record<string, unknown> = { getConductorMcpPort: () => 0, issueMcpSessionToken: () => 'tok', registerClaudeReviewSession: () => {}, releaseMcpSessionProvider: () => {}, recordHeldToolSession: () => {} }
  for (const name of Object.keys(real)) if (/^(register|unregister)\w*ReviewSession$|^dispose\w*ReviewUsage$/.test(name)) stub[name] = () => {}
  // A start that fails after its bind started its telemetry: the review's registration is inside the bind's last call
  // (its tools' registration), after the telemetry has started.
  stub.registerClaudeReviewSession = () => { if (h.failReview) throw new Error('review failed') }
  return stub
})
vi.mock('../../../src/main/providers', async () => (await import('../../helpers/provider-package-parts')).withProviderPackageParts(await (() => ({
  providerCapability: () => ({ enabled: true }),
  getProvider: (id: string) => ({
    resolveBinary: () => ({ cmd: 'claude', source: 'system' }),
    buildSpawnCommand: (opts: Record<string, any>) => {
      if (opts.provider !== W.id) return { cmd: 'pwsh', args: [], env: {} }
      h.built.push(opts)
      if (h.failBuild) throw new Error('build failed')
      const hooks = opts[`${W.id}Hooks`]
      return { cmd: opts.realmLaunch.executable, args: [], env: { ...opts.realmLaunch.env }, hooksInstalled: !!hooks && h.hooksInstalled, ...(opts.resume ? { resumeId: opts.resume.uuid } : {}) }
    },
    ...(id === W.id ? {
      prepareSessionHooks: (sid: string) => ({ hookFile: `/tmp/second-hooks/${sid}/hook.json`, dispose: () => { h.disposed.push(sid) } }),
      // A kept session's hook file written again at its take-over, and its folder's removal.
      rewriteSessionHooks: (folder: string, sid: string) => ({ hookFile: `${folder}/hook.json`, dispose: () => { h.disposed.push(`rewritten ${sid}`) } }),
      removeSessionHookFolder: (folder: string) => { h.removedFolders.push(folder) },
    } : {}),
    ingestSessionTelemetry: (sid: string, opts: Record<string, any>) => {
      const src: FakeSource = { sid, opts, stop: vi.fn(), noteExactRollout: vi.fn(() => h.exactResult), recheckShared: vi.fn() }
      h.sources.push(src)
      return src
    },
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

const pm = await import('../../../src/main/pty-manager')
const { spawnPty, killPty, routeHookTranscriptPath, beginSpawnPreparation } = pm
const dir = await import('../../../src/main/sessions/session-directory')
const { setKeptTakeOver } = await import('../../../src/main/sessions/kept-launches')
const lb = await import('../../../src/main/sessions/launch-bindings')
const holdsToken = (lb as unknown as Record<string, (sid: string) => boolean>)[`holds${W.Cap}GatewayToken`]
const pmExport = <F>(name: string): F => (pm as unknown as Record<string, F>)[name]
const hookTranscript = pmExport<(sid: string, p: string) => boolean>(`note${W.Cap}HookTranscript`)
const keptOf = pmExport<(sid: string) => { uuid: string; cwd: string } | undefined>(`getKept${W.Cap}Conversation`)
const keptSourceOf = pmExport<(sid: string) => { unconfirmed: boolean } | undefined>(`getKept${W.Cap}ConversationSource`)
const rolloutOf = pmExport<(sid: string) => { path: string; sessionsDir: string } | null>(`${W.id}RolloutForSessionContext`)
const KEPT_MAX = pmExport<number>(`KEPT_${W.UP}_CONVERSATIONS_MAX`)
const ROLLOUTS_MAX = pmExport<number>(`${W.UP}_CONTEXT_ROLLOUTS_MAX`)


const fakeWin = { isDestroyed: () => false, webContents: { send: () => {} } } as unknown as Parameters<typeof spawnPty>[0]
let seq = 0
const fresh = (): string => `pq${String(++seq).padStart(22, '0')}`
function launch(tag: string) {
  const lease = { release: vi.fn(), accountId: `acct-${tag}` }
  return { lease, executable: `/proven/${tag}/agent`, env: { PATH: '/usr/bin' }, sessionsDir: `/res/realms/${tag}/sessions` }
}
const start = (sid: string, extra: Record<string, unknown> = {}, l = launch('a')) => {
  spawnPty(fakeWin, sid, { cwd: os.tmpdir(), provider: W.id, [`${W.id}Options`]: { permissionsPreset: 'read-only' }, [`${W.id}Launch`]: l, ...extra } as never)
  return l
}
const exitOf = (p: FakePty) => { for (const cb of [...p.exit]) cb({ exitCode: 0 }) }
/** The run's agent, the record's launch provider and the part's id, in that order. */
const agreement = (sid: string) => [dir.currentRun(sid)?.agent ?? null, dir.launchProviderOf(sid), dir.partOf(sid)?.id ?? null]
/** The kept CLI's terminal, as the session helper hands it over. */
function keptPty() {
  return {
    pid: 4343, cols: 120, rows: 30, process: 'node', handleFlowControl: false,
    onData: () => ({ dispose: () => {} }), onExit: () => ({ dispose: () => {} }),
    write: () => {}, resize: () => {}, clear: () => {}, pause: () => {}, resume: () => {}, kill: () => {},
  }
}

beforeEach(() => {
  h.ptys = []; h.built = []; h.sources = []; h.registered = []; h.unregistered = []; h.disposed = []
  h.hooksInstalled = true; h.exactResult = null; h.failBuild = false; h.failSpawn = false; h.failReview = false; h.warns = []; h.claudeSinks = []; h.removedFolders = []; h.midStart = null
  setKeptTakeOver(null)
})

describe('the second provider\'s run part', () => {
  it('is the run\'s from its adoption: one part, of its provider, holding its launch\'s lease', () => {
    const sid = fresh()
    const l = start(sid)
    const run = dir.currentRun(sid)!
    expect(run.provider?.id).toBe(W.id)
    expect(dir.partOf(sid)).toBe(run.provider)
    expect(dir.partsOf(W.id).filter(([id]) => id === sid)).toHaveLength(1)
    const holds = (pm as unknown as Record<string, (s: string, l: unknown) => boolean>)[`holds${W.Cap}LaunchLease`]
    expect(holds(sid, l.lease)).toBe(true)
  })

  it('a kill leaves it on the ending run until that run\'s exit; the next run has its own', () => {
    const sid = fresh()
    start(sid)
    const first = dir.currentRun(sid)!
    const old = h.ptys.at(-1)!
    killPty(sid, { reason: 'restart' })
    expect(dir.partOf(sid)).toBeNull()
    expect(dir.tabPartsOf(sid, W.id)).toEqual([first.provider!.part])
    start(sid)
    const second = dir.currentRun(sid)!
    expect(second.provider!.part).not.toBe(first.provider!.part)
    expect(dir.tabPartsOf(sid, W.id)).toEqual([second.provider!.part, first.provider!.part])
    exitOf(old)
    expect(dir.tabPartsOf(sid, W.id)).toEqual([second.provider!.part])
  })

  it('the session\'s end drops it with the run; a respawn as the default provider carries none', () => {
    const sid = fresh()
    start(sid)
    exitOf(h.ptys.at(-1)!)
    expect(dir.partOf(sid)).toBeNull()
    expect(dir.tabPartsOf(sid, W.id)).toEqual([])
    spawnPty(fakeWin, sid, { cwd: os.tmpdir() } as never)
    // S2.7, second part: the default provider's run carries its own part now, and none of the second provider's.
    expect(dir.currentRun(sid)?.provider?.id).toBe(W.other)
    expect(dir.partOf(sid)?.id).not.toBe(W.id)
    expect(dir.tabPartsOf(sid, W.id)).toEqual([])
  })

  // Review round 1 (MINOR), signed off as a named deviation (the base kept it by the tab's id until the tab's next
  // teardown). Its part goes with the spawn's claims, so it is stopped at the failure, as that teardown stopped it:
  // once, and the sessions reading beside it told to re-check. The failure is inside the bind's last call (its tools'
  // registration, where the review registers), after the telemetry has started, so the telemetry the bind started is running when the launch fails. Red when the failure's unwind
  // does not stop it (no stop, no re-check by the session beside it).
  it('a start that fails after its bind started its telemetry: stopped once, the others told, no part left', () => {
    const other = fresh()
    start(other)
    const beside = h.sources.at(-1)!
    const sid = fresh()
    h.failReview = true
    expect(() => start(sid)).toThrow(/review failed/)
    const source = h.sources.at(-1)!
    expect(source.sid, 'the bind of the failed launch started it').toBe(sid)
    expect(h.sources.filter((s) => s.sid === sid), 'one source for the failed launch').toHaveLength(1)
    expect(source.stop, 'stopped at the failure').toHaveBeenCalledTimes(1)
    expect(beside.recheckShared, 'the session reading beside it re-checks').toHaveBeenCalledTimes(1)
    expect(beside.stop).not.toHaveBeenCalled()
    expect(dir.partOf(sid)).toBeNull()
    expect(dir.partsOf(W.id).some(([id]) => id === sid), 'no part of the session, a run\'s or a spawn\'s').toBe(false)
    // Once: nothing later reaches a telemetry the failure already stopped (its process's end, the tab's teardown).
    exitOf(h.ptys.at(-1)!)
    killPty(sid)
    expect(source.stop, 'stopped once, whatever follows').toHaveBeenCalledTimes(1)
    expect(dir.partsOf(W.id).some(([id]) => id === sid)).toBe(false)
  })

  it('a failed start leaves no part, spawned or held', () => {
    const sid = fresh()
    h.failBuild = true
    expect(() => start(sid)).toThrow(/build failed/)
    expect(dir.partOf(sid)).toBeNull()
    expect(dir.partsOf(W.id).some(([id]) => id === sid)).toBe(false)
  })
})

describe('the run\'s agent, the record\'s launch provider and the part\'s id agree', () => {
  it('after an adoption', () => {
    const sid = fresh()
    start(sid)
    expect(agreement(sid)).toEqual([W.id, W.id, W.id])
  })

  it('after a take-over of a session the helper kept', () => {
    const sid = fresh()
    const kept = keptPty()
    setKeptTakeOver((s) => (s === sid ? { pty: kept as never, kept: { folder: os.tmpdir(), at: Date.now() - 1000, conversation: null, account: 'acct-a', hookFolder: null } as never } : null))
    const spawned = h.ptys.length
    start(sid)
    expect(h.ptys.length, 'taken over: nothing spawned').toBe(spawned)
    expect(dir.currentRun(sid)?.ptyProcess).toBe(kept)
    expect(agreement(sid)).toEqual([W.id, W.id, W.id])
  })
})

describe('a take-over on a spawn whose part is another provider\'s', () => {
  // Review round 1 (NIT): unreachable in S2.7.1 (only the second provider makes a part), reachable once the default
  // provider makes its own (S2.7.2). The hook file the take-over wrote again carries a fresh gateway token; with no part
  // of its own to keep it, it is let go of at once, as one not written: the file disposed, the token given back.
  it('lets go of the hook file it wrote again and of its token', () => {
    const sid = fresh()
    dir.spawnPartOf(sid, W.other, () => ({}))
    const kept = keptPty()
    setKeptTakeOver((s) => (s === sid ? { pty: kept as never, kept: { folder: os.tmpdir(), at: Date.now() - 1000, conversation: null, account: 'acct-a', hookFolder: '/kept/second-hooks' } as never } : null))
    start(sid)
    expect(dir.currentRun(sid)?.ptyProcess, 'taken over').toBe(kept)
    expect(h.registered, 'a token minted for the file written again').toContain(sid)
    expect(h.disposed, 'the file written again, disposed').toContain(`rewritten ${sid}`)
    expect(h.unregistered, 'its token given back').toContain(sid)
    expect(holdsToken(sid), 'no token mark left').toBe(false)
    expect(h.removedFolders, 'its folder goes, as a file not written again').toContain('/kept/second-hooks')
  })
})

// Review round 1 (MINOR, plan Q7): the part rides in the record's spawn slot from its making to the adoption (no holder
// exists at every spawn's identity: S2.6 gives one lazily). In that stretch the launch's own unwinds reach it by the
// tab's id, as the maps by the tab's id were reached before S2.7. Pinned: the making and the adoption are one
// synchronous stretch (nothing that runs after the launch's own code sees a spawn's part), and no spawn part outlives
// its spawn, whichever way out of it the spawn takes.
describe('the part before the run', () => {
  /** The tab's entries among the provider's parts: its run's, then a spawn's under way. */
  const entries = (sid: string): unknown[] => dir.partsOf(W.id).filter(([id]) => id === sid).map(([, part]) => part)
  /** No spawn part: at most the current run's own. */
  const noSpawnPart = (sid: string): void => {
    const own = dir.currentRun(sid)?.provider?.part
    expect(entries(sid), 'no part of a spawn left').toEqual(own === undefined ? [] : [own])
  }
  const options = (l = launch('p')) => ({ cwd: os.tmpdir(), provider: W.id, [`${W.id}Options`]: { permissionsPreset: 'read-only' }, [`${W.id}Launch`]: l }) as never

  it('made and adopted in one synchronous stretch: what runs after the launch\'s own code sees the run\'s part', async () => {
    const sid = fresh()
    let inside: { run: unknown; part: unknown } | null = null
    let after: { run: unknown; part: unknown; entries: unknown[] } | null = null
    h.midStart = () => {
      inside = { run: dir.currentRun(sid), part: dir.partOf(sid)?.part }
      queueMicrotask(() => { after = { run: dir.currentRun(sid), part: dir.partOf(sid)?.part, entries: entries(sid) } })
    }
    start(sid)
    await Promise.resolve()
    const run = dir.currentRun(sid)!
    expect(inside!.run, 'no run while its process starts').toBeNull()
    expect(inside!.part, 'the spawn\'s part, made before its process').toBe(run.provider!.part)
    expect(after!.run, 'the next turn: the run is adopted').toBe(run)
    expect(after!.part).toBe(run.provider!.part)
    expect(after!.entries, 'and no spawn part beside it').toEqual([run.provider!.part])
  })

  it('a start that lands: only the run\'s own part', () => {
    const sid = fresh()
    start(sid)
    noSpawnPart(sid)
    expect(entries(sid)).toHaveLength(1)
  })

  it('a start that fails before its process, as its process starts, or after it started: none', () => {
    for (const fail of ['failBuild', 'failSpawn', 'failReview'] as const) {
      const sid = fresh()
      h[fail] = true
      expect(() => start(sid), fail).toThrow()
      h[fail] = false
      noSpawnPart(sid)
      expect(entries(sid), fail).toEqual([])
    }
  })

  it('a take-over that fails after it attached: none', () => {
    const sid = fresh()
    const kept = keptPty()
    setKeptTakeOver((s) => (s === sid ? { pty: kept as never, kept: { folder: os.tmpdir(), at: Date.now() - 1000, conversation: null, account: 'acct-a', hookFolder: null } as never } : null))
    h.failReview = true
    expect(() => start(sid)).toThrow(/review failed/)
    expect(entries(sid)).toEqual([])
    expect(dir.partOf(sid)).toBeNull()
  })

  it('a deferred start: none while it waits, nor once it is abandoned, cancelled or superseded; its own when it lands', () => {
    const waits = (sid: string) => beginSpawnPreparation(fakeWin, sid, W.id as never)
    const abandoned = fresh()
    const a = waits(abandoned)
    expect(entries(abandoned), 'while it waits').toEqual([])
    a.abandon()
    expect(entries(abandoned)).toEqual([])
    const cancelled = fresh()
    waits(cancelled)
    killPty(cancelled, { reason: 'close' })
    expect(entries(cancelled)).toEqual([])
    const superseded = fresh()
    waits(superseded)
    h.failBuild = true
    expect(() => start(superseded)).toThrow(/build failed/)
    h.failBuild = false
    expect(entries(superseded), 'superseded by a start that failed').toEqual([])
    const failed = fresh()
    const f = waits(failed)
    h.failBuild = true
    expect(() => f.spawn(options())).toThrow(/build failed/)
    h.failBuild = false
    expect(entries(failed), 'its own start failed').toEqual([])
    const landed = fresh()
    waits(landed).spawn(options())
    noSpawnPart(landed)
    expect(entries(landed)).toHaveLength(1)
  })
})
