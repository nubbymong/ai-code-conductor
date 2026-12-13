/**
 * S2.7 PR 1, pins written on the base before any source line: what the second
 * provider's thirteen per-session facts answer by the tab's id at the moments
 * the teardown ledger does not visit, the two bounded tab facts' bounds and
 * orders, and the hook path. Green on the base and unchanged by S2.7 (the
 * stores move into the provider's run part and the tab's slot; no answer may
 * change).
 *
 * Drives the REAL spawnPty with node-pty, the providers and the rest of main
 * mocked (the hook tests' stack in tests/unit/main/); nothing is
 * started. Names no provider by its word (the WP1 gate): the second provider
 * is the one PROVIDER_IDS lists after the default, and the names pty-manager.ts
 * spells with its word are built from its id.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import * as os from 'os'
import * as path from 'path'

interface FakePty { cmd: string; exit: Array<(e: { exitCode: number }) => void>; kill: ReturnType<typeof vi.fn> }
interface FakeSource { sid: string; opts: Record<string, any>; stop: ReturnType<typeof vi.fn>; noteExactRollout: ReturnType<typeof vi.fn> }
const TOKEN = '0f8b6a2c-1d3e-4f50-9a61-7b2c3d4e5f60'
/** The second provider's id, and its word as pty-manager.ts's names spell it. */
const W = await vi.hoisted(async () => {
  const { PROVIDER_IDS, DEFAULT_PROVIDER_ID } = await import('../../../src/shared/providers')
  const id = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
  return { id, Cap: id.charAt(0).toUpperCase() + id.slice(1), UP: id.toUpperCase() }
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
  warns: [] as string[],
  claudeSinks: [] as string[],
}))

vi.mock('node-pty', () => ({
  spawn: (cmd: string) => {
    if (h.failSpawn) throw new Error('File not found: ' + cmd)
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
  const stub: Record<string, unknown> = { getConductorMcpPort: () => 0, issueMcpSessionToken: () => 'tok', registerClaudeReviewSession: () => {}, releaseMcpSessionProvider: () => {} }
  for (const name of Object.keys(real)) if (/^(register|unregister)\w*ReviewSession$|^dispose\w*ReviewUsage$/.test(name)) stub[name] = () => {}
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
    } : {}),
    ingestSessionTelemetry: (sid: string, opts: Record<string, any>) => {
      const src: FakeSource = { sid, opts, stop: vi.fn(), noteExactRollout: vi.fn(() => h.exactResult) }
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
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => {} }))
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
const { spawnPty, killPty, routeHookTranscriptPath } = pm
const { sessionStoresForTest } = await import('../../../src/main/sessions/launch-bindings')
const { releaseTabScope } = await import('../../../src/main/sessions/session-directory')
const pmExport = <F>(name: string): F => (pm as unknown as Record<string, F>)[name]
const hookTranscript = pmExport<(sid: string, p: string) => boolean>(`note${W.Cap}HookTranscript`)
const keptOf = pmExport<(sid: string) => { uuid: string; cwd: string } | undefined>(`getKept${W.Cap}Conversation`)
const keptSourceOf = pmExport<(sid: string) => { unconfirmed: boolean } | undefined>(`getKept${W.Cap}ConversationSource`)
const rolloutOf = pmExport<(sid: string) => { path: string; sessionsDir: string } | null>(`${W.id}RolloutForSessionContext`)
const KEPT_MAX = pmExport<number>(`KEPT_${W.UP}_CONVERSATIONS_MAX`)
const ROLLOUTS_MAX = pmExport<number>(`${W.UP}_CONTEXT_ROLLOUTS_MAX`)

/** The thirteen facts S2.7 PR 1 moves, under the ledger's names. */
const MOVED = ['launchLeases', 'telemetrySources', 'hookFiles', 'hookedLaunches', 'hooksHeard', 'gatewayTokens', 'resumedById', 'refusedHookLogged',
  'lastHookRollout', 'askSessions', 'folderSpellings', 'keptConversations', 'contextRollouts'] as const
type Moved = typeof MOVED[number]
const facts = (sid: string): Record<Moved, boolean | null> => {
  const all = sessionStoresForTest(sid) as Record<string, boolean | null>
  return Object.fromEntries(MOVED.map((f) => [f, all[f]])) as Record<Moved, boolean | null>
}
/** The facts held, by name, in the order MOVED lists them. */
const held = (sid: string): Moved[] => MOVED.filter((f) => facts(sid)[f] === true)

const fakeWin = { isDestroyed: () => false, webContents: { send: () => {} } } as unknown as Parameters<typeof spawnPty>[0]
let seq = 0
const fresh = (): string => `pp${String(++seq).padStart(22, '0')}`
const ID = (n: number): string => `019dd000-0001-7000-8000-${n.toString(16).padStart(12, '0')}`
function launch(tag: string) {
  const lease = { release: vi.fn(), accountId: `acct-${tag}` }
  return { lease, executable: `/proven/${tag}/agent`, env: { PATH: '/usr/bin' }, sessionsDir: `/res/realms/${tag}/sessions` }
}
const start = (sid: string, extra: Record<string, unknown> = {}, l = launch('a')) => {
  spawnPty(fakeWin, sid, { cwd: os.tmpdir(), provider: W.id, [`${W.id}Options`]: { permissionsPreset: 'read-only' }, [`${W.id}Launch`]: l, ...extra } as never)
  return l
}
const source = (sid: string): FakeSource => [...h.sources].reverse().find((s) => s.sid === sid)!
const claim = (sid: string, id: string, exact = true) => source(sid).opts.onClaim({ id, cwd: '/p/demo', certain: true, exact })
const roll = (sid: string, tag: string) => source(sid).opts.onRollout({ path: `/res/realms/a/sessions/${tag}.jsonl`, sessionsDir: '/res/realms/a/sessions' })
const exitLast = () => { const p = h.ptys.at(-1)!; for (const cb of [...p.exit]) cb({ exitCode: 0 }) }
const exitOf = (p: FakePty) => { for (const cb of [...p.exit]) cb({ exitCode: 0 }) }
const rollout = (id: string) => `/res/realms/a/sessions/2026/09/29/rollout-2026-09-29T10-00-00-${id}.jsonl`
const claudeSinks = { attribute: (sid: string) => { h.claudeSinks.push(`attribute ${sid}`) }, bind: (sid: string) => { h.claudeSinks.push(`bind ${sid}`) } }

beforeEach(() => {
  h.ptys = []; h.built = []; h.sources = []; h.registered = []; h.unregistered = []; h.disposed = []
  h.hooksInstalled = true; h.exactResult = null; h.failBuild = false; h.failSpawn = false; h.warns = []; h.claudeSinks = []
})

describe('the two bounded tab facts (the kept conversation, the context rollout)', () => {
  it('512 each: the 513th tab drops the oldest; set again, a tab is the newest', () => {
    expect(KEPT_MAX).toBe(512)
    expect(ROLLOUTS_MAX).toBe(512)
    const ids = Array.from({ length: 512 }, () => fresh())
    for (const [i, sid] of ids.entries()) { start(sid); claim(sid, ID(i + 1)); roll(sid, sid); killPty(sid) }
    expect(ids.every((sid) => keptOf(sid) !== undefined && rolloutOf(sid) !== null)).toBe(true)
    // Set again (a Restart resumes its conversation; its watcher names its rollout): the first tab is the newest of both.
    start(ids[0]); roll(ids[0], ids[0]); killPty(ids[0])
    const extra = fresh()
    start(extra); claim(extra, ID(9999)); roll(extra, extra); killPty(extra)
    expect([keptOf(ids[1]), rolloutOf(ids[1])], 'the oldest of each went').toEqual([undefined, null])
    expect(keptOf(ids[0])?.uuid, 'set again: kept').toBe(ID(1))
    expect(rolloutOf(ids[0])).not.toBeNull()
    expect(keptOf(extra)?.uuid).toBe(ID(9999))
    expect(ids.slice(2).every((sid) => keptOf(sid) !== undefined && rolloutOf(sid) !== null)).toBe(true)
  })

  it('the two orders are their own: one tab can be the oldest of one fact and not of the other', () => {
    const ids = Array.from({ length: 512 }, () => fresh())
    for (const [i, sid] of ids.entries()) { start(sid); claim(sid, ID(i + 1)); killPty(sid) }
    // The rollouts in the other order, from each tab's own watcher (no new launch).
    for (const sid of [...ids].reverse()) roll(sid, sid)
    const extra = fresh()
    start(extra); claim(extra, ID(7777)); roll(extra, extra); killPty(extra)
    expect(keptOf(ids[0]), 'the oldest conversation').toBeUndefined()
    expect(rolloutOf(ids[0]), 'its rollout is the newest but one').not.toBeNull()
    expect(rolloutOf(ids[511]), 'the oldest rollout').toBeNull()
    expect(keptOf(ids[511]), 'its conversation is not the oldest').toBeDefined()
  })

  it('both survive the kill, the exit and the close', () => {
    const sid = fresh()
    start(sid)
    claim(sid, ID(1))
    roll(sid, 'one')
    killPty(sid)
    expect([keptOf(sid)?.uuid, rolloutOf(sid)?.path]).toEqual([ID(1), '/res/realms/a/sessions/one.jsonl'])
    exitLast()
    expect([keptOf(sid)?.uuid, rolloutOf(sid)?.path]).toEqual([ID(1), '/res/realms/a/sessions/one.jsonl'])
    killPty(sid, { reason: 'close' })
    releaseTabScope(sid)
    expect([keptOf(sid)?.uuid, rolloutOf(sid)?.path]).toEqual([ID(1), '/res/realms/a/sessions/one.jsonl'])
    expect([facts(sid).keptConversations, facts(sid).contextRollouts]).toEqual([true, true])
  })

  it('a tab that restarts as another kind and back still answers both, and resumes its conversation', () => {
    const sid = fresh()
    start(sid)
    claim(sid, ID(2))
    roll(sid, 'two')
    killPty(sid)
    spawnPty(fakeWin, sid, { cwd: os.tmpdir() } as never)
    expect([keptOf(sid)?.uuid, rolloutOf(sid)?.path]).toEqual([ID(2), '/res/realms/a/sessions/two.jsonl'])
    killPty(sid)
    start(sid)
    expect((h.built.at(-1)!.resume as { uuid: string }).uuid).toBe(ID(2))
    expect(keptOf(sid)?.uuid).toBe(ID(2))
  })
})

describe('by the tab\'s id, at the moments the ledger does not visit', () => {
  it('a run holds its run facts; between its kill and the next start only the tab facts and the token mark are held', () => {
    const sid = fresh()
    start(sid, { isAsk: true })
    claim(sid, ID(3), false)
    roll(sid, 'three')
    h.exactResult = { id: ID(3), cwd: '/p' }
    hookTranscript(sid, rollout(ID(3)))
    expect(held(sid)).toEqual(['launchLeases', 'telemetrySources', 'hookFiles', 'hookedLaunches', 'hooksHeard', 'gatewayTokens', 'lastHookRollout', 'askSessions', 'folderSpellings', 'keptConversations', 'contextRollouts'])
    killPty(sid)
    expect(held(sid)).toEqual(['gatewayTokens', 'keptConversations', 'contextRollouts'])
    exitLast()
    expect(held(sid)).toEqual(['keptConversations', 'contextRollouts'])
  })

  it('a resume by id is held for the run; a refused path\'s mark too', () => {
    const sid = fresh()
    start(sid, { resume: { uuid: ID(4), cwd: '/p/demo' } })
    hookTranscript(sid, '/elsewhere/refused.jsonl')
    expect(held(sid)).toEqual(['launchLeases', 'telemetrySources', 'hookFiles', 'hookedLaunches', 'hooksHeard', 'gatewayTokens', 'resumedById', 'refusedHookLogged', 'folderSpellings', 'keptConversations'])
    killPty(sid)
    expect(held(sid)).toEqual(['gatewayTokens', 'keptConversations'])
  })

  it('a failed start: its lease given back, its hook file disposed, no Ask mark, its token given back', () => {
    const sid = fresh()
    h.failBuild = true
    const l = launch('a')
    expect(() => start(sid, { isAsk: true }, l)).toThrow(/build failed/)
    expect(l.lease.release).toHaveBeenCalledTimes(1)
    expect(h.disposed).toEqual([sid])
    expect(h.unregistered).toEqual([sid])
    expect(held(sid)).toEqual([])
  })

  it('a Restart whose old exit comes after the next run: the next run\'s facts stay', () => {
    const sid = fresh()
    start(sid, { isAsk: true })
    const old = h.ptys.at(-1)!
    killPty(sid, { reason: 'restart' })
    start(sid, { isAsk: true })
    const before = held(sid)
    expect(before).toEqual(['launchLeases', 'telemetrySources', 'hookFiles', 'hookedLaunches', 'gatewayTokens', 'askSessions', 'folderSpellings'])
    exitOf(old)
    expect(held(sid)).toEqual(before)
    killPty(sid)
    exitLast()
    expect(held(sid)).toEqual([])
  })

  it('a respawn as Claude Code holds none of the run facts; its token is not the second provider\'s', () => {
    const sid = fresh()
    start(sid, { isAsk: true })
    killPty(sid)
    spawnPty(fakeWin, sid, { cwd: os.tmpdir() } as never)
    expect(held(sid)).toEqual([])
  })
})

describe('the hook path', () => {
  it('a launch given no hooks answers true and takes nothing', () => {
    h.hooksInstalled = false
    const sid = fresh()
    start(sid)
    expect(hookTranscript(sid, rollout(ID(5)))).toBe(true)
    expect(source(sid).noteExactRollout).not.toHaveBeenCalled()
    expect(facts(sid).hooksHeard).toBe(false)
  })

  it('the first hook heard marks the kept conversation; the same rollout twice is one take; a refused path is said once a launch', () => {
    const sid = fresh()
    start(sid)
    claim(sid, ID(6), false)
    expect(keptSourceOf(sid)?.unconfirmed).toBe(false)
    h.exactResult = null
    expect(hookTranscript(sid, '/elsewhere/a.jsonl')).toBe(true)
    expect(keptSourceOf(sid)?.unconfirmed, 'heard: an inferred claim is unconfirmed').toBe(true)
    hookTranscript(sid, '/elsewhere/b.jsonl')
    expect(h.warns.filter((w) => w.includes(sid) && w.includes('said once')).length).toBe(1)
    h.exactResult = { id: ID(6), cwd: '/p' }
    hookTranscript(sid, rollout(ID(6)))
    hookTranscript(sid, rollout(ID(6)))
    expect(source(sid).noteExactRollout.mock.calls.filter(([p]) => p === rollout(ID(6))).length).toBe(1)
    killPty(sid)
    start(sid)
    h.exactResult = null
    hookTranscript(sid, '/elsewhere/c.jsonl')
    expect(h.warns.filter((w) => w.includes(sid) && w.includes('said once')).length, 'said again for the next launch').toBe(2)
  })

  it('after the kill: true, and nothing taken; after the exit, the tab is no longer the provider\'s', () => {
    const sid = fresh()
    start(sid)
    killPty(sid)
    expect(hookTranscript(sid, rollout(ID(7)))).toBe(true)
    expect(source(sid).noteExactRollout).not.toHaveBeenCalled()
    exitLast()
    expect(hookTranscript(sid, rollout(ID(7)))).toBe(false)
  })

  it('a Claude Code tab falls through to Claude\'s sinks; the second provider\'s does not', () => {
    const claude = fresh()
    spawnPty(fakeWin, claude, { cwd: os.tmpdir() } as never)
    routeHookTranscriptPath(claude, '/claude/projects/x/0b1c2d3e-0000-4000-8000-000000000001.jsonl', claudeSinks)
    expect(h.claudeSinks).toEqual([`attribute ${claude}`, `bind ${claude}`])
    const sid = fresh()
    start(sid)
    routeHookTranscriptPath(sid, rollout(ID(8)), claudeSinks)
    expect(h.claudeSinks).toEqual([`attribute ${claude}`, `bind ${claude}`])
  })
})
