/**
 * beta.34 S2.1.2 (planning #307 phase 3, part 2): the teardown ledger, part 2,
 * for the session helper's kinds.
 *
 * Part 1 (teardown-ledger.test.ts) drives the three tab kinds through the
 * session helper on this computer against a FAKE manager (its rows there are
 * calls), and the three through the helper on another machine. This file
 * drives:
 *  - the same three on this computer against the REAL SessionHelperManager,
 *    its holders the fake holder (tests/unit/main/session-helper-fake-holder.ts),
 *    and reads the manager's own per-session state at each ending
 *    (SessionHelperManager.storesForTest). keptForTabs and the rest of the
 *    adoption surface (released, reclaimed, adoptable, keepers, bindings,
 *    agentsNotCleared) are LEFT ALONE: held by no ending and changed by none;
 *  - the three on another machine (part 1's harness: the real remote launch
 *    over a fake ssh, a fake holder), reading the remote helper's per-tab
 *    marks, its session endings, and the helper hook feed;
 *  - the fourth take-over and kept start of plan 2.5: a helper tab that
 *    re-attaches to the session kept for it (remote-helper/session.ts
 *    attachedToKept).
 *
 * Endings here: P1, P2, P3.2 and P7.3 (the sweep), with real timers (the
 * helper's streams). Part 1 drives the other four of its eight for these kinds'
 * own facts; part 2's other endings (P4.1 to P9) are driven on this computer
 * through node-pty (teardown-ledger-part-2.test.ts). A Restart's respawn of an
 * agent tab through the real manager waits for the old holder's end by design
 * (manager.ts endingFor), so its exit order is the manager's, not this file's.
 *
 * Expectations are by lifetime class; a row asserted through a stand-in counts
 * as a call. This file names no provider by its word (the WP1 gate).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

interface StandIn { file: string; args: string[]; writes: string[]; kills: number; feed(d: string): void; exit(code?: number): void; handle: Record<string, unknown> }
const h = vi.hoisted(() => {
  const state = {
    root: '',
    runs: [] as StandIn[],
    sent: [] as Array<[string, unknown]>,
    settings: {} as Record<string, unknown>,
    tabCalls: [] as string[],
    otherChildren: [] as string[],
    marks: new Map<string, boolean>(),
    gateway: null as unknown,
    nextPid: 7_000_001,
    byPid: new Map<number, StandIn>(),
    make: (file: string, args: string[]): StandIn => {
      const dataCbs: Array<(d: string) => void> = []
      const exitCbs: Array<(e: { exitCode: number }) => void> = []
      const rec: StandIn = {
        file, args: [...(args ?? [])], writes: [], kills: 0,
        feed: (d) => { for (const cb of [...dataCbs]) cb(d) },
        exit: (code = 0) => { for (const cb of [...exitCbs]) cb({ exitCode: code }) },
        handle: {},
      }
      const pid = state.nextPid++
      state.byPid.set(pid, rec)
      rec.handle = {
        pid, cols: 80, rows: 24, process: file,
        onData: (cb: (d: string) => void) => { dataCbs.push(cb); return { dispose() {} } },
        onExit: (cb: (e: { exitCode: number }) => void) => { exitCbs.push(cb); return { dispose() {} } },
        write: (d: string) => { rec.writes.push(String(d)) },
        resize() {}, pause() {}, resume() {}, clear() {}, on() {},
        kill: () => { rec.kills++ },
        _agent: { inSocket: { on() {} } },
      }
      state.runs.push(rec)
      return rec
    },
  }
  return state
})

vi.mock('../../../src/main/process-alive', () => ({ processGone: (pid: unknown) => { const rec = typeof pid === 'number' ? h.byPid.get(pid) : undefined; return rec ? rec.kills > 0 : false } }))
const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => [], fromWebContents: () => null }),
  nativeTheme: { shouldUseDarkColors: false, on() {} },
  app: { getPath: () => os.tmpdir(), getAppPath: () => process.cwd(), getVersion: () => '0.0.0-test', on: () => {}, quit: () => {}, isPackaged: false },
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) }, on: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) }, removeHandler() {} },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
  dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
  shell: { openExternal: async () => {} },
  clipboard: { read: async () => [], readText: async () => '' },
  nativeImage: { createFromBuffer: () => ({}) },
  Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
  screen: { getAllDisplays: () => [] },
}))
vi.mock('node-pty', () => ({ spawn: (file: string, args: string[]) => h.make(file, args).handle }))
vi.mock('child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('child_process')>()
  const refuse = (file: unknown): never => { h.otherChildren.push(String(file)); throw new Error('no program is started in this test') }
  return {
    ...real,
    execFile: ((_file: string, _args: string[], _opts: unknown, cb?: (err: Error | null, stdout: string) => void) => { queueMicrotask(() => cb?.(null, '')); return { on() {}, kill() {}, unref() {} } }) as unknown as typeof real.execFile,
    spawn: refuse as unknown as typeof real.spawn,
    spawnSync: refuse as unknown as typeof real.spawnSync,
    execFileSync: refuse as unknown as typeof real.execFileSync,
    execSync: refuse as unknown as typeof real.execSync,
    exec: refuse as unknown as typeof real.exec,
    fork: refuse as unknown as typeof real.fork,
  }
})
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.root, getDataDirectory: () => h.root, registerSetupHandlers: () => {}, writeCliSetupPty: () => {} }))
vi.mock('../../../src/main/logging/logging-service', () => ({ getLogSupervisor: () => null, getTranscriptBinder: () => null }))
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../src/main/conductor-mcp-server')>()), getConductorMcpPort: () => 0 }))
vi.mock('../../../src/main/claude-cli-version', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/claude-cli-version')>()),
  ensureClaudeCliVersion: () => {},
  probeClaudeCliVersion: async () => null,
}))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/canvas/canvas-plugin', () => ({ ensureCanvasPlugin: () => null, canvasSkillFiles: () => [] }))
// The Hooks gateway is the real one, said to be listening; it starts no server.
vi.mock('../../../src/main/hooks', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/hooks')>()
  const { HooksGateway } = await import('../../../src/main/hooks/hooks-gateway')
  const gw = new HooksGateway({ emit: () => {}, defaultPort: 0 })
  Object.assign(gw, { status: () => ({ enabled: true, listening: true, port: 51234 }) })
  h.gateway = gw
  return { ...real, getGateway: () => gw, isExactBindSourceActive: () => true }
})
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => {} }))
vi.mock('../../../src/main/hooks/per-session-settings', async () => {
  const nodeFs = await import('node:fs')
  const nodePath = await import('node:path')
  const file = (name: string): string => nodePath.join(h.root, 'home', '.claude', name)
  const write = (p: string): string => { nodeFs.mkdirSync(nodePath.dirname(p), { recursive: true }); nodeFs.writeFileSync(p, '{}'); return p }
  const remove = (p: string): void => { try { nodeFs.unlinkSync(p) } catch { /* not there */ } }
  return {
    writeLocalSessionSettings: (sid: string) => { write(file(`ccc-status-${sid}.url`)); return write(file(`settings-${sid}.json`)) },
    writeLocalSessionMcpConfig: (sid: string) => write(file(`mcp-${sid}.json`)),
    writeLocalSessionStatusUrl: (sid: string) => { write(file(`ccc-status-${sid}.url`)) },
    removeLocalSessionSettings: (sid: string) => remove(file(`settings-${sid}.json`)),
    removeLocalSessionMcpConfig: (sid: string) => remove(file(`mcp-${sid}.json`)),
    removeLocalSessionStatusUrl: (sid: string) => remove(file(`ccc-status-${sid}.url`)),
    getLocalSessionStatusUrlPath: (sid: string) => file(`ccc-status-${sid}.url`),
    getLocalSessionSettingsPath: (sid: string) => file(`settings-${sid}.json`),
    getLocalSessionMcpConfigPath: (sid: string) => file(`mcp-${sid}.json`),
    noteKeptLaunchStatusLine: () => {},
  }
})
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: (name: string) => (name === 'settings' ? h.settings : {}),
  readConfigChecked: (name: string) => ({ value: name === 'settings' ? h.settings : {}, outcome: 'ok' }),
  getConfigDir: () => h.root,
}))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => {
  const nodePath = await import('node:path')
  return {
    ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
    isValidProfileId: () => false,
    getProfileConfigDir: (id: string) => nodePath.join(h.root, 'profiles', id),
    getPrimaryProfileId: () => null,
    assertAccountActive: () => {},
    setupProfileLinks: () => {}, syncPrimaryCredentialsWithGlobal: () => {}, backupProfileHomeToCanonical: () => {},
    checkProfileCredentialFolders: () => Promise.resolve(),
    withProfileHome: (env: Record<string, string>) => ({ ...env }),
    sharedRoot: () => nodePath.join(h.root, 'home', '.claude'),
    readProfileAccountEmail: () => null,
    listProfiles: () => [],
  }
})
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => new Proxy({}, { get: (_t, k) => (k === 'then' ? undefined : () => null) }) }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: async () => ({ ok: true }) }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/session-registry', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/session-registry')>()
  return {
    ...real,
    markPtySessionAlive: (id: string) => { h.marks.set(id, true); return real.markPtySessionAlive(id) },
    markPtySessionGone: (id: string) => { h.marks.set(id, false); return real.markPtySessionGone(id) },
  }
})
vi.mock('../../../src/main/remote-helper', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/remote-helper')>()
  return { ...real, forgetRemoteHelperTab: (id: string, restart?: boolean) => { h.tabCalls.push(`forgetRemoteHelperTab ${id}`); return real.forgetRemoteHelperTab(id, restart) } }
})
vi.mock('../../../src/main/sessions/kept-launches', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/sessions/kept-launches')>()
  return { ...real, keptTabClosed: (id: string) => { h.tabCalls.push(`keptTabClosed ${id}`); return real.keptTabClosed(id) } }
})

const pm = await import('../../../src/main/pty-manager')
const { spawnPty, killAllPty, writePty, isSessionWritable, isSessionLiveOrStarting, getActivePtySessionIds } = pm
const { isPtySessionLive } = await import('../../../src/main/session-registry')
const { sessionStoresForTest, sessionRunForTest, SESSION_STORE_NAMES } = await import('../../../src/main/sessions/launch-bindings')
type Fact = keyof typeof SESSION_STORE_NAMES
const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const { SessionHelperManager, setSessionHelper } = await import('../../../src/main/session-helper/manager')
const { heldAgentSessionId } = await import('../../../src/main/session-helper/protocol')
const { composeProviders } = await import('../../../src/main/providers/compose')
const { registerProviderPackage, tryGetProviderPackage, _resetProviderRegistryForTest } = await import('../../../src/main/providers/core')
const { PROVIDER_IDS, DEFAULT_PROVIDER_ID } = await import('../../../src/shared/providers')
const { setRemoteHelperDeps, remoteTabStoresForTest, noteRestoredRemoteTabs } = await import('../../../src/main/remote-helper')
const { remoteSessionId, remoteEndingForTest } = await import('../../../src/main/remote-helper/session')
const { helperHookStoresForTest, helperHookEvent, endHelperHooks, startHookSignals } = await import('../../../src/main/session-signals/hooks')
const { setGateway } = await import('../../../src/main/hooks')
const { RING_BUFFER_CAP } = await import('../../../src/main/hooks/hooks-types')
const { identityStoresForTest, noteRemoteSessionProfile } = await import('../../../src/main/claude-account-identity')
const { remoteReviewTarget } = await import('../../../src/main/remote-helper/review-sessions')
const { dropResumeAtFreshStart } = await import('../../../src/main/fresh-conversation')
const { FakeSsh, result } = await import('../remote-helper/fake-ssh')
const { FakeHelper, FakeHolder } = await import('../main/session-helper-fake-holder')

const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
const named = (shape: string): string => shape.replace('{w}', SECOND).replace('{W}', SECOND.charAt(0).toUpperCase() + SECOND.slice(1))

// ---------------------------------------------------------------------------
// Classes: part 1's (teardown-ledger.test.ts CLASS, held to the same facts below) and this file's.
// ---------------------------------------------------------------------------

type Klass = 'run' | 'killTail' | 'kept' | 'gone' | 'end' | 'start' | 'restart' | 'bounded' | 'close' | 't1' | 'alone'
const CORE: Record<Fact, Klass> = {
  ptySessions: 'run', launchPendingSessions: 'run', pendingWrites: 'run', recentWrites: 'run', shellOnlyProfileHolds: 'run',
  sshNonceBySession: 'run', sshEntryNonceBySession: 'run', sshFlows: 'run', sshOscBuffers: 'run', lastResumeTarget: 'run',
  launchLeases: 'run', telemetrySources: 'run', hookFiles: 'run', hookedLaunches: 'run', hooksHeard: 'run', resumedById: 'run',
  refusedHookLogged: 'run', lastHookRollout: 'run', askSessions: 'run', folderSpellings: 'run',
  notIndexedSessions: 'run', claudeTranscripts: 'run', claudeFolders: 'run',
  sshTmuxWrappedBySession: 'killTail', endDispatchedBySession: 'killTail',
  sshTargetBySession: 'kept', sshSetupTargetBySession: 'kept',
  agentRunFolders: 'gone', windowClosersOnExit: 'gone', endingRuns: 'gone',
  livePtySessions: 'end', sessionMeta: 'end', indexedRuns: 'end', gatewayTokens: 'end',
  refreshWaitSpawns: 'start', restartKills: 'restart',
  keptConversations: 'bounded', contextRollouts: 'bounded', uncertainConversations: 'bounded', takenLeases: 'bounded',
}
const CORE_FACTS = Object.keys(SESSION_STORE_NAMES) as Fact[]

interface Fam { name: string; read(id: string): Record<string, boolean>; klass: Record<string, Klass> }
/** The real manager's per-session state (manager.ts:892-943). */
let manager: InstanceType<typeof SessionHelperManager>
const managerLog: string[] = []
let helper: InstanceType<typeof FakeHelper>
const sidOf = new Map<string, string>()
const MANAGER: Fam = {
  name: 'manager',
  read: (id) => manager.storesForTest(id, sidOf.get(id) ?? manager.sidFor(id)),
  klass: {
    // The terminal through the helper and its ending: until its holder's session has ended. Its routes are a WeakMap
    // keyed by that terminal and never deleted (manager.ts agentRoutes): read through live, so not counted as state.
    live: 'gone', agentRoutes: 'gone', endings: 'gone',
    // The app's saved tabs: rewritten at each save, never by an ending.
    savedTabs: 'bounded', savedTabAccounts: 'bounded',
    // The adoption surface: left alone.
    keptForTabs: 'alone', released: 'alone', reclaimed: 'alone', adoptable: 'alone', keepers: 'alone', bindings: 'alone',
    agentClears: 'alone', agentsNotCleared: 'alone',
  },
}
/** The remote helper's per-tab marks (remote-helper/index.ts), its session endings (session.ts:1212) and the helper hook feed. */
const REMOTE: Fam = {
  name: 'remote',
  read: (id) => ({
    ...remoteTabStoresForTest(id), sessionEndings: remoteEndingForTest(remoteSessionId(id)), ...prefixed('hooks ', helperHookStoresForTest(id)),
    'identity remoteProfileBySession': identityStoresForTest(id).remoteProfileBySession, 'review target': remoteReviewTarget(id) !== null,
  }),
  klass: {
    // The tab's open terminal: its own exit and kill wrappers (remote-helper/index.ts).
    openTabs: 'run',
    // The start's route mark: the kill wrapper and T1's forgetRemoteHelperTab; a natural exit keeps it to the next start.
    startedThroughHelper: 'killTail',
    // How the helper holds it: T1's forgetRemoteHelperTab only (a close or a Restart, never a sweep), or the next start.
    heldAs: 't1',
    // Until the helper session's process ends; and the hook feed, which the holder's end lets go (signals.ended).
    sessionEndings: 'gone', 'hooks helperRings': 'gone', 'hooks helperOverflowed': 'gone', 'hooks helperLostLogged': 'gone',
    // The tab's: forgetRemoteHelperTab, a close only.
    signInTabs: 'close', freshAsked: 'close', programRestarts: 'close', statusModels: 'close', promptsSeen: 'close',
    lastPath: 'close', todayTabs: 'close', restoredTabs: 'close', keptOn: 'close', keptShown: 'close', clockShown: 'close', conversations: 'close',
    // The account a helper tab's session is open on (claude-account-identity.ts): T5's clearClaudeAccount.
    'identity remoteProfileBySession': 'end',
    // A review on its machine (remote-helper/review-sessions.ts): T3's unbindLaunchRegistrations, at the kill or the end.
    'review target': 'run',
  },
}
function prefixed(p: string, r: Readonly<Record<string, boolean>>): Record<string, boolean> {
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [`${p}${k}`, v]))
}

type Point = 'kill' | 'gone' | 'end'
interface At { fired: ReadonlySet<Point>; close: boolean; t1: boolean }
function releases(k: Klass, at: At): boolean {
  const f = at.fired
  switch (k) {
    case 'run': return f.has('kill') || f.has('end')
    case 'killTail': return f.has('kill')
    case 'kept': return f.has('kill')
    case 'gone': return f.has('gone')
    case 'end': return f.has('end')
    case 'start': return false
    case 'restart': return f.has('end')
    case 'bounded': return false
    case 'close': return at.close
    case 't1': return at.t1
    case 'alone': return false
  }
}

type Snap = Record<string, boolean>
interface Keys { runs: unknown[]; leases?: unknown[]; cannot: Partial<Record<Fact, string>> }
const seenHeld = new Set<string>()
const byState = new Set<string>()
const byCall = new Set<string>()
const rowsMet = new Set<string>()
/** Facts whose release is read through another key (a WeakMap's key): never counted as proved by state. */
const THROUGH_KEY = new Set(['manager agentRoutes'])
const byKey = new Set<string>()
let cells = 0
/** Whether the re-attached tab's kill-time read ran (its exit can come within the close). */
let reattachKilledRead = false

function snap(id: string, keys: Keys, fam: Fam): Snap {
  const raw = sessionStoresForTest(id, { runs: keys.runs, leases: keys.leases ?? [], conversations: [] } as never) as Record<string, boolean | null>
  const s: Snap = {}
  for (const f of CORE_FACTS) {
    if (keys.cannot[f]) { expect(raw[f], `${f} has no key here`).toBeNull(); s[f] = false; continue }
    expect(raw[f], `the reader cannot answer ${f}`).not.toBeNull()
    s[f] = raw[f] === true
    if (s[f]) seenHeld.add(f)
  }
  const own = fam.read(id)
  for (const [k, klass] of Object.entries(fam.klass)) {
    expect(typeof own[k], `the reader cannot answer ${fam.name} ${k}`).toBe('boolean')
    s[`${fam.name} ${k}`] = own[k]
    if (own[k]) seenHeld.add(`${fam.name} ${k}`)
    if (klass === 'alone') expect(own[k], `${fam.name} ${k} is left alone: held by no session here`).toBe(false)
  }
  expect(isSessionWritable(id), 'isSessionWritable').toBe(s.ptySessions)
  expect(isSessionLiveOrStarting(id), 'isSessionLiveOrStarting').toBe(s.ptySessions || s.refreshWaitSpawns)
  expect(getActivePtySessionIds().includes(id), 'getActivePtySessionIds').toBe(s.ptySessions)
  expect(isPtySessionLive(id), 'isPtySessionLive against the reader').toBe(s.livePtySessions)
  expect(h.marks.get(id) === true, 'the live mark against its calls').toBe(isPtySessionLive(id))
  return s
}
function expectLedger(kind: string, ending: string, point: string, before: Snap, now: Snap, at: At, fam: Fam): void {
  cells++
  const all: Array<[string, Klass]> = [...CORE_FACTS.map((f): [string, Klass] => [f, CORE[f]]), ...Object.entries(fam.klass).map(([k, c]): [string, Klass] => [`${fam.name} ${k}`, c])]
  for (const [f, klass] of all) {
    const label = `${kind} ${ending} ${point}: ${f} (${klass})`
    if (releases(klass, at)) {
      expect(now[f], `${label} must be let go`).toBe(false)
      if (before[f]) (THROUGH_KEY.has(f) ? byKey : byState).add(f)
    } else if (before[f]) {
      expect(now[f], `${label} must survive this ending`).toBe(true)
    }
  }
}

async function until(ok: () => boolean, what: string, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}

const mainFrame = {}
const win = { webContents: { mainFrame, send: (ch: string, d: unknown) => { h.sent.push([ch, d]) } }, isDestroyed: () => false } as never
const fromWindow = { sender: (win as { webContents: unknown }).webContents, senderFrame: mainFrame }
let killHandler: (...a: unknown[]) => unknown
const ipcKill = (id: string, reason?: 'restart'): void => { killHandler({}, id, reason) }
let project = ''

/** A stand-in program, named by an absolute path as the helper requires (protocol.ts checkLaunch); nothing runs it. */
const standIn = (name: string): string => path.join(h.root, 'bin', `stand-in-${name}.exe`)
function registerStandIns(): void {
  composeProviders()
  const real = PROVIDER_IDS.map((id) => tryGetProviderPackage(id)!)
  _resetProviderRegistryForTest()
  for (const pkg of real) {
    const own: Record<string, unknown> = pkg.id === DEFAULT_PROVIDER_ID
      ? { resolveBinary: () => ({ cmd: standIn('claude'), args: [] }), buildSpawnCommand: () => ({ cmd: standIn('shell'), args: [], env: {} }), ingestSessionTelemetry: () => ({ stop() {} }) }
      : {
        resolveBinary: () => ({ cmd: standIn('agent'), args: [] }),
        prepareSessionHooks: (sid: string) => ({ hookFile: path.join(h.root, 'hooks', sid, 'hook.json'), dispose() {} }),
        buildSpawnCommand: (o: Record<string, unknown>) => ({ cmd: standIn('agent'), args: [], env: {}, hooksInstalled: !!o[named('{w}Hooks')] }),
        ingestSessionTelemetry: () => ({ stop() {}, noteExactRollout: () => null }),
      }
    const session = Object.assign(Object.create(Object.getPrototypeOf(pkg.session) as object), pkg.session, own)
    registerProviderPackage({ ...pkg, session, capabilities: { ...pkg.capabilities, 'session.launch': { state: 'supported' } } } as never)
  }
}

interface Run { keys: Keys; exit(): void; exits(): number }
interface Kind { name: string; fam: Fam; options(l?: unknown): Record<string, unknown>; start(id: string): Promise<Run>; holds: string[] }
const lease = () => ({ id: 1, accountId: 'acct-ledger', providerId: SECOND, kind: 'session', ownerId: 'ledger', released: false, releases: 0, release() { this.releases++ } })
const NO_LEASE = 'its launch takes no account lease here'
const NO_CLAIM = 'its watcher claims no conversation here'
let seq = 0
const sid = (k: number, ending: string): string => `ledgerh${String(k).padStart(2, '0')}${ending.replace('.', '')}${String(++seq).padStart(10, '0')}`.slice(0, 24)

/** A run through the real manager: its process the HelperPty pty-manager registered, its exit counted on it. The app's
 *  saved tabs name the tab first (planning #518), as its store saves them: the manager keeps them by tab id. */
const savedTab = (id: string): void => { manager.noteSavedTabs([{ id, label: 'ledger tab', providerAccountId: `acct-${'0'.repeat(16)}` }]) }
async function heldRun(id: string, holderSid: string): Promise<Run> {
  sidOf.set(id, holderSid)
  try {
    await until(() => helper.holders.get(holderSid)?.attached != null && helper.holders.get(holderSid)?.launch != null, `${id}'s holder to be attached and launched`)
  } catch (err) {
    throw new Error(`${(err as Error).message}; holders ${[...helper.holders.keys()].join(',')}; wanted ${holderSid}; node-pty ${h.runs.map((r) => r.file).join(',')}; routes ${manager.routesPlain()} ${manager.routesAgents()}; state ${manager.serviceState().state}; log ${managerLog.slice(-4).join(' | ').slice(0, 600)}; told ${JSON.stringify(h.sent.filter(([c]) => c.endsWith(id)).slice(-3)).slice(0, 300)}`)
  }
  const holder = helper.holders.get(holderSid)!
  const proc = sessionRunForTest(id) as { onExit(cb: () => void): unknown } | undefined
  expect(proc, `${id}: its process is registered`).toBeDefined()
  let exits = 0
  proc!.onExit(() => { exits++ })
  return { keys: { runs: [proc], cannot: { takenLeases: NO_LEASE, uncertainConversations: NO_CLAIM } }, exit: () => { if (holder.endsAsked === 0) holder.exitChild(0) }, exits: () => exits }
}

function hereKinds(): Kind[] {
  return [
    {
      name: 'helper-here terminal', fam: MANAGER,
      holds: ['ptySessions', 'livePtySessions', 'sessionMeta', 'manager live', 'manager savedTabs', 'manager savedTabAccounts'],
      options: () => ({ cwd: project, shellOnly: true, plainTerminal: true }),
      async start(id) { savedTab(id); spawnPty(win, id, this.options() as never); return heldRun(id, manager.sidFor(id)) },
    },
    {
      name: 'helper-here Claude Code', fam: MANAGER,
      holds: ['ptySessions', 'agentRunFolders', 'livePtySessions', 'sessionMeta', 'manager live', 'manager agentRoutes', 'manager savedTabs', 'manager savedTabAccounts'],
      options: () => ({ cwd: project, provider: DEFAULT_PROVIDER_ID }),
      async start(id) { savedTab(id); spawnPty(win, id, this.options() as never); return heldRun(id, heldAgentSessionId(id, DEFAULT_PROVIDER_ID as never)) },
    },
    {
      name: 'helper-here second provider', fam: MANAGER,
      holds: ['ptySessions', 'agentRunFolders', 'livePtySessions', 'sessionMeta', 'manager live', 'manager agentRoutes', 'manager savedTabs', 'manager savedTabAccounts'],
      options: (l: unknown = lease()) => ({ cwd: project, provider: SECOND, [named('{w}Launch')]: { lease: l, executable: path.join(h.root, 'bin', 'agent'), env: { PATH: '/usr/bin' }, sessionsDir: path.join(h.root, 'realm', 'sessions') } }),
      async start(id) {
        savedTab(id)
        const l = lease()
        spawnPty(win, id, this.options(l) as never)
        const run = await heldRun(id, heldAgentSessionId(id, SECOND as never))
        return { ...run, keys: { ...run.keys, leases: [l], cannot: { uncertainConversations: NO_CLAIM } } }
      },
    },
  ]
}

// The remote machine (part 1's harness).
const SHA = 'a'.repeat(64)
const MACHINE = {
  did: '0123456789abcdef0123456789abcdef', host: 'linux-box.example', port: 22, user: 'ops', label: 'Linux box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/ops', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/local/bin/claude',
  path: '/usr/local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
  [SECOND]: { path: '/home/ops/.local/bin/agent', version: '0.157.1' },
}
const SSH_TAB = { host: 'linux-box.example', port: 22, username: 'ops', remotePath: '~/work', detachable: false }
/** An SSH Persistent tab: its holder runs until it is ended, and a sweep lets go of it. */
const PERSISTENT_TAB = { host: 'linux-box.example', port: 22, username: 'ops', remotePath: '~/work' }
let holder: InstanceType<typeof FakeHolder> | null = null
let store = ''
let untilEnded = false
const hookEvents: string[] = []
function plugInRemote(): void {
  const ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: process.platform,
    settings: () => ({ remoteSessionsThroughHelper: true }),
    machines: { findByTarget: () => MACHINE, get: () => MACHINE, list: () => [MACHINE], installId: () => 'f'.repeat(32) } as never,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: () => {},
    // The app's wiring of the hook feed (ipc/remote-machines-handlers.ts): events into the feed ring, its end at the holder's.
    signals: { toolsServed: () => true, status: () => {}, event: (id: string, e: unknown) => { hookEvents.push(id); helperHookEvent(id, e as never, { remote: true }) }, serve: () => false, ended: (id: string) => { endHelperHooks(id) } } as never,
  })
  const record = (): Record<string, unknown> => {
    const r: Record<string, unknown> = { ...holder!.record(), endpoint: `/tmp/aicc-1000/${holder!.sid}-0123456789abcdef.sock` }
    if (untilEnded) { r.away = null; r.lifetime = 'until-ended' }
    return r
  }
  ssh.host = {
    answer: (c) => {
      const n = c.values[0]
      if (c.script === 'hold') {
        if (untilEnded && holder!.launch && !holder!.ended) return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 3 }
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(record())}\n` }
      }
      if (c.script === 'list') {
        const sessions = holder!.launch && !holder!.ended ? [record()] : []
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions, removed: 0, skipped: 0 })}\n` }
      }
      if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\ndev@example.com\n` }
      if (c.script === 'reads' || c.script === 'files' || c.script === 'unsession') return { stdout: result(n, {}) }
      return { code: 1 }
    },
    bridge: () => (holder!.ended ? null : holder!.connect()),
  }
}
function remoteKinds(): Kind[] {
  type Seeds = { hooks: boolean; conversation: boolean; fresh: boolean }
  const kind = (name: string, extra: Record<string, unknown>, o: Seeds): Kind => ({
    name, fam: REMOTE,
    holds: ['ptySessions', 'livePtySessions', 'sessionMeta', 'remote openTabs', 'remote startedThroughHelper', 'remote lastPath', 'remote restoredTabs',
      ...(o.hooks ? ['remote hooks helperRings', 'remote hooks helperOverflowed', 'remote hooks helperLostLogged', 'remote promptsSeen', 'remote identity remoteProfileBySession', 'remote review target'] : []),
      ...(o.conversation ? ['remote conversations', 'remote statusModels'] : []),
      ...(o.fresh ? ['remote freshAsked'] : [])],
    options: () => ({ ssh: SSH_TAB, cols: 100, rows: 30, ...extra }),
    async start(id) {
      holder = new FakeHolder(remoteSessionId(id), id, store)
      const held = holder
      held.caps = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status']
      // A start that asks for a new conversation (fresh-conversation.ts, the spawn door's first step).
      if (o.fresh) dropResumeAtFreshStart(id, { ...this.options(), freshConversation: true })
      let open!: () => void
      held.endGate = new Promise<void>((r) => { open = r })
      spawnPty(win, id, this.options() as never)
      await until(() => held.attached !== null && held.launch !== null, `${id} attached`)
      writePty(id, 'hello\r')
      // The renderer's restore names the tab; the helper's hook feed carries one of its events.
      handlers.get('pty:tabsRestored')!(fromWindow, [{ id, tmuxConfigId: 'ledgerconfig1' }])
      // An agent tab's hook feed (a terminal has none: remote-helper/index.ts plainTerminalPty): a prompt from its holder,
      // then through the feed's own door one event saying the holder dropped some, and enough to overflow its ring.
      if (o.hooks) {
        held.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', ...(o.conversation ? { session_id: '0123abcd-0123-4abc-8def-0123456789ab' } : {}) })
        await until(() => remoteTabStoresForTest(id).promptsSeen, `${id}: its prompt seen`)
        if (o.conversation) {
          const c = held.attached
          expect(c?.ackedCaps.includes('status'), 'its connection takes status frames').toBe(true)
          c!.sendJson({ t: 'status', seq: 1, payload: { model: { display_name: 'Opus' } } })
          await until(() => remoteTabStoresForTest(id).statusModels, `${id}: its status model`)
        }
        // The account its session is open on, through the identity module's own door (statusline-watcher.ts's account path).
        noteRemoteSessionProfile(id, 'ledgerprofile')
        helperHookEvent(id, { kind: 'Notification', payload: { hook_event_name: 'Notification' }, lost: 1 }, { remote: true })
        for (let i = 0; i < RING_BUFFER_CAP; i++) helperHookEvent(id, { kind: 'Notification', payload: { hook_event_name: 'Notification' } }, { remote: true })
      }
      const proc = sessionRunForTest(id) as { onExit(cb: () => void): unknown } | undefined
      expect(proc, `${name}: its process is registered`).toBeDefined()
      let exits = 0
      proc!.onExit(() => { exits++ })
      return { keys: { runs: [proc], cannot: { takenLeases: 'on the other machine', uncertainConversations: 'on the other machine' } }, exit: () => { open(); if (held.endsAsked === 0) held.exitChild(0) }, exits: () => exits }
    },
  })
  return [
    kind('remote Claude Code', {}, { hooks: true, conversation: true, fresh: false }),
    kind('remote second provider', { provider: SECOND, [named('{w}Options')]: { model: 'stand-in-model', permissionsPreset: 'standard' } }, { hooks: true, conversation: false, fresh: false }),
    kind('remote terminal', { shellOnly: true }, { hooks: false, conversation: false, fresh: true }),
  ]
}

type Ending = 'P1' | 'P2' | 'P3.2' | 'P7.3'
const ENDINGS: Ending[] = ['P1', 'P2', 'P3.2', 'P7.3']

async function drive(kind: Kind, k: number, ending: Ending): Promise<void> {
  const id = sid(k, ending)
  h.tabCalls.length = 0
  const run = await kind.start(id)
  const before = snap(id, run.keys, kind.fam)
  for (const f of kind.holds) expect(before[f], `${kind.name} holds ${f} before ${ending}`).toBe(true)
  const at = (fired: Point[], close = false, t1 = close): At => ({ fired: new Set(fired), close, t1 })
  const exited = async (): Promise<void> => { run.exit(); await until(() => run.exits() > 0, `${id}'s exit`) }
  const settled = async (): Promise<void> => { await until(() => !kind.fam.read(id).live && !kind.fam.read(id).sessionEndings, `${id}'s holder to end`) }
  switch (ending) {
    case 'P1':
      await exited(); await settled()
      expectLedger(kind.name, ending, 'exited', before, snap(id, run.keys, kind.fam), at(['gone', 'end']), kind.fam)
      break
    case 'P2':
      ipcKill(id)
      expectLedger(kind.name, ending, 'killed', before, snap(id, run.keys, kind.fam), at(['kill'], true), kind.fam)
      await exited(); await settled()
      expectLedger(kind.name, ending, 'exited', before, snap(id, run.keys, kind.fam), at(['kill', 'gone', 'end'], true), kind.fam)
      expect(h.tabCalls, 'a close forgets the tab and ends the session kept for it').toEqual([`forgetRemoteHelperTab ${id}`, `keptTabClosed ${id}`])
      byCall.add('a close forgets the tab and ends its kept session (T1)')
      break
    case 'P3.2':
      ipcKill(id, 'restart')
      expectLedger(kind.name, ending, 'killed', before, snap(id, run.keys, kind.fam), at(['kill'], false, true), kind.fam)
      await exited(); await settled()
      expectLedger(kind.name, ending, 'exited', before, snap(id, run.keys, kind.fam), at(['kill', 'gone', 'end'], false, true), kind.fam)
      break
    case 'P7.3':
      killAllPty()
      expectLedger(kind.name, ending, 'killed', before, snap(id, run.keys, kind.fam), at(['kill']), kind.fam)
      await exited(); await settled()
      expectLedger(kind.name, ending, 'exited', before, snap(id, run.keys, kind.fam), at(['kill', 'gone', 'end']), kind.fam)
      expect(h.tabCalls, 'a sweep never closes a tab').toEqual([])
      byCall.add('a sweep never closes a tab (T1)')
      break
  }
  // keptForTabs and the rest of the adoption surface: left alone (snap asserts each false at every read).
  rowsMet.add('the manager\'s adoption surface is left alone')
}

beforeAll(async () => {
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'teardown-ledger-h-')))
  project = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'teardown-ledger-h-project-')))
  for (const d of [path.join(h.root, 'bin'), path.join(h.root, 'home', '.claude'), path.join(h.root, 'install')]) fs.mkdirSync(d, { recursive: true })
  registerPtyHandlers(() => win)
  killHandler = handlers.get('pty:kill')!
  registerStandIns()
  // The hook feed takes the helper's events while the gateway listens (session-signals/hooks.ts helperHooksTaken).
  startHookSignals()
  setGateway(h.gateway as never)
})
afterAll(() => {
  setSessionHelper(null)
  setRemoteHelperDeps(null)
  _resetProviderRegistryForTest()
  for (const dir of [h.root, project]) {
    if (dir && path.basename(dir).startsWith('teardown-ledger-h-') && path.dirname(dir) === fs.realpathSync.native(os.tmpdir())) fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe('the session helper on this computer: the real manager', () => {
  beforeAll(async () => {
    const bundled = path.join(h.root, 'install', 'aicc-helper.exe')
    fs.writeFileSync(bundled, 'MZ the installed helper')
    // node-pty's bundled ConPTY, which the helper copies beside itself (session-helper/install.ts): stand-in files.
    const conpty = path.join(h.root, 'install', 'conpty')
    fs.mkdirSync(conpty, { recursive: true })
    fs.writeFileSync(path.join(conpty, 'conpty.dll'), 'MZ stand-in conpty.dll')
    fs.writeFileSync(path.join(conpty, 'OpenConsole.exe'), 'MZ stand-in OpenConsole.exe')
    helper = new FakeHelper()
    manager = new SessionHelperManager({
      platform: 'win32', root: path.join(h.root, 'helper'), bundled,
      exec: async (file: string, args: string[]) => helper.exec(file, args),
      openStream: async (endpoint: string) => helper.openStream(endpoint),
      spawnDirect: (file: string, args: string[]) => h.make(file, args).handle as never,
      conptySource: () => conpty,
      log: (m: string) => { managerLog.push(m) },
      // The app's tool and hook routes (session-helper/app-wiring.ts), as stand-ins: the routes themselves are the manager's.
      tools: {
        [DEFAULT_PROVIDER_ID]: { serve: () => true, serving: () => true, useRelayConfig: () => 'switched' },
        [SECOND]: { serve: () => true, serving: () => true, relayLaunch: (_id: string, launch: { args: unknown }) => ({ args: typeof launch.args === 'string' ? launch.args : [...(launch.args as string[])] }) },
      },
      hooks: { [DEFAULT_PROVIDER_ID]: { taking: () => true, useHelperHooks: () => 'switched', event: () => {}, ended: (id: string) => { endHelperHooks(id) } } },
    } as never)
    await manager.start({ atStartup: true, plain: true, agents: true })
    await until(() => manager.serviceState().state === 'ready', 'the helper to be ready')
    setSessionHelper(manager)
  })
  afterAll(async () => {
    setSessionHelper(null)
    await Promise.race([Promise.resolve(manager.shutdown()), new Promise((r) => setTimeout(r, 3000))])
  })
  afterEach(async () => {
    killAllPty()
    for (const held of helper.holders.values()) if (held.endsAsked === 0 && held.child !== 'exited') held.exitChild(0)
    await new Promise((r) => setTimeout(r, 30))
    h.runs.length = 0
    expect(h.otherChildren).toEqual([])
  })
  hereKinds().forEach((kind, k) => {
    for (const ending of ENDINGS) {
      it(`${kind.name}, ${ending}`, async () => { await drive(kind, k, ending) }, 20_000)
    }
  })
})

describe('the session helper on another machine: the remote helper\'s marks', () => {
  beforeAll(() => { store = fs.mkdtempSync(path.join(h.root, 'holder-')); untilEnded = false; plugInRemote() })
  afterAll(() => { setRemoteHelperDeps(null) })
  afterEach(async () => {
    killAllPty()
    await new Promise((r) => setTimeout(r, 50))
    h.runs.length = 0
    expect(h.otherChildren).toEqual([])
  })
  remoteKinds().forEach((kind, k) => {
    for (const ending of ENDINGS) it(`${kind.name}, ${ending}`, async () => { await drive(kind, 10 + k, ending) }, 20_000)
  })
})

describe('a helper tab re-attaches to the session kept for it (plan 2.5)', () => {
  beforeAll(() => { store = fs.mkdtempSync(path.join(h.root, 'holder-kept-')); untilEnded = true; plugInRemote() })
  afterAll(() => { untilEnded = false; setRemoteHelperDeps(null) })
  it('a sweep lets go of an SSH Persistent tab\'s session and keeps the tab\'s marks; its next start attaches, launches nothing, and is a run as a launch\'s is, to its close', async () => {
    const id = sid(20, 'RA')
    holder = new FakeHolder(remoteSessionId(id), id, store)
    holder.caps = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status']
    const held = holder
    spawnPty(win, id, { ssh: PERSISTENT_TAB, cols: 100, rows: 30 } as never)
    await until(() => held.attached !== null && held.launch !== null, 'the first start attached')
    const first = sessionRunForTest(id) as { onExit(cb: () => void): unknown }
    let firstExits = 0
    first.onExit(() => { firstExits++ })
    const keys: Keys = { runs: [first], cannot: { takenLeases: 'on the other machine', uncertainConversations: 'on the other machine' } }
    const before = snap(id, keys, REMOTE)
    // The sweep (a quit, an update): let go of, not ended; the tab's own marks stay.
    killAllPty()
    await until(() => held.attached === null, 'let go')
    await until(() => firstExits > 0, 'the first run\'s exit')
    expect(held.endsAsked, 'a sweep ends no session kept for its tab').toBe(0)
    const swept = snap(id, keys, REMOTE)
    for (const k of Object.keys(REMOTE.klass).filter((x) => REMOTE.klass[x] === 'close')) if (before[`remote ${k}`]) expect(swept[`remote ${k}`], `the sweep kept remote ${k}`).toBe(true)
    // The next start: it attaches to the session kept for it.
    spawnPty(win, id, { ssh: PERSISTENT_TAB, cols: 100, rows: 30 } as never)
    await until(() => held.attached !== null, 'attached again')
    const again = sessionRunForTest(id) as { attachedToKept?: boolean; onExit(cb: () => void): unknown }
    expect(again.attachedToKept, 'the start attached to the kept session').toBe(true)
    expect(held.requests.filter((r) => r.t === 'term.launch').length, 'nothing was launched again').toBe(1)
    byCall.add('re-attach: nothing was launched again')
    const keys2: Keys = { ...keys, runs: [again] }
    const attached = snap(id, keys2, REMOTE)
    for (const f of ['ptySessions', 'livePtySessions', 'sessionMeta', 'remote openTabs', 'remote startedThroughHelper']) expect(attached[f], `the re-attached tab holds ${f}`).toBe(true)
    // Its close: the run's facts and the tab's marks go; its exit is the session's end.
    let exits = 0
    again.onExit(() => { exits++ })
    ipcKill(id)
    // A close ends the session kept for the tab (keptTabClosed); its exit can come at once.
    if (exits === 0) {
      reattachKilledRead = true
      expectLedger('re-attached', 'P2', 'killed', attached, snap(id, keys2, REMOTE), { fired: new Set(['kill']), close: true, t1: true }, REMOTE)
    }
    await until(() => exits > 0, 'the re-attached run\'s exit')
    await until(() => !remoteEndingForTest(remoteSessionId(id)), 'its ending settled')
    expectLedger('re-attached', 'P2', 'exited', attached, snap(id, keys2, REMOTE), { fired: new Set(['kill', 'gone', 'end']), close: true, t1: true }, REMOTE)
    rowsMet.add('re-attach: a kept session attached to is a run')
  }, 30_000)
})

describe('the two class tables', () => {
  it('this file\'s copy of part 1\'s classes covers exactly part 1\'s facts', () => {
    expect(Object.keys(CORE).sort()).toEqual([...CORE_FACTS].sort())
  })
})

/** The facts no kind here holds at an ending, each with why. */
const NOT_HELD: Record<string, string> = {
  'remote heldAs': 'set only for a hold anchored by a kept exec or an SSH Persistent tab its machine does not keep (index.ts noteHeldAs); neither here',
  'remote signInTabs': 'set by a sign-in tab on another machine (index.ts remoteSignInPty), which needs an account profile there; the sign-in tab is driven on this computer (teardown-ledger-part-2.test.ts)',
  'remote programRestarts': 'set by a Restart of the CLI on its machine (restartRemoteProgram), itself an ending this file does not drive; the next start takes it',
}
const ROWS = ['the manager\'s adoption surface is left alone', 're-attach: a kept session attached to is a run']

describe('the acquisition guard, helpers', () => {
  it('every fact was held at some point, or is listed with why; the counts are printed', () => {
    // This file's own families. Part 1's 40 facts are guarded by part 1's acquisition guard; here each kind's are held to
    // their classes, and the count held here is printed.
    const facts = [...Object.keys(MANAGER.klass).map((k) => `manager ${k}`), ...Object.keys(REMOTE.klass).map((k) => `remote ${k}`)]
    const coreHeld = CORE_FACTS.filter((f) => seenHeld.has(f)).length
    const alone = Object.keys(MANAGER.klass).filter((k) => MANAGER.klass[k] === 'alone').map((k) => `manager ${k}`)
    const neverHeld = facts.filter((f) => !seenHeld.has(f) && !alone.includes(f) && NOT_HELD[f] === undefined)
    expect(neverHeld, 'never held: the ledger would pass them vacuously').toEqual([])
    for (const r of ROWS) expect(rowsMet.has(r), `row "${r}" was never met`).toBe(true)
    process.stderr.write(`[teardown-ledger helpers] cells ${cells}; facts ${facts.length} of the manager and the remote helper, and part 1's ${CORE_FACTS.length} (${coreHeld} held here); ${byState.size} proved by state, ${byKey.size} through its key, ${byCall.size} by call; re-attach kill-time read ${reattachKilledRead ? 'ran' : 'not run (its exit came within the close)'}; left alone ${alone.length}; never held ${Object.keys(NOT_HELD).length}\n`)
  })
})
