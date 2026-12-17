/**
 * beta.34 S2.1.2: the teardown ledger, part 2,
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
 *    agentsNotCleared: seven facts in all) are NEVER HELD here: each is asserted
 *    not added at every read, and none is counted as proved. agentClears is not
 *    among them: it is class gone, held from an agent respawn until the earlier
 *    holder has ended (P3.1, P4.1);
 *  - the three on another machine (part 1's harness: the real remote launch
 *    over a fake ssh, a fake holder), reading the remote helper's per-tab
 *    marks, its session endings, and the helper hook feed;
 *  - the fourth take-over and kept start of plan 2.5: a helper tab that
 *    re-attaches to the session kept for it (remote-helper/session.ts
 *    attachedToKept);
 *  - the late latch on another machine: a helper tab's first attach that
 *    arrives after a Restart arms no Watchdog (remote-helper/index.ts, the
 *    `over` guard on the arm, and the terminal's own ending check).
 *
 * Endings here: all fourteen of the ledger (P1, P2, P3.1, P3.2, P3.3, P4.1,
 * P4.2, P5, P6, P7.1, P7.2, P7.3, P8, P9) for each of the six kinds, with real
 * timers (the helper's streams), save the cells NOT_DRIVEN lists with why. The
 * grace with no exit (P7.2, P7.3) is not waited for (6 s of real time): part 1
 * and part 2 read it on fake timers. Each holder's end is held until the test
 * reports its exit (FakeHolder.endGate), so every kill-time read runs.
 *
 * P8 (a write error): a terminal through the helper never throws on a write
 * (helper-pty.ts write queues or sends on its connection), so the error is
 * injected on the registered terminal, as part 2's node-pty stand-in injects
 * it. That drives pty-manager's own P8 path for this transport: since S2.6
 * (H4) the error ends the run (killed, its rows let go), and the helper's
 * output sites ask isCurrent, so its later output reaches no tab.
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
    /** S2.6 H3: the tab whose mark as live throws (the last statement of a start after its adoption), or null. */
    throwAlive: null as string | null,
    gateway: null as unknown,
    nextPid: 7_000_001,
    byPid: new Map<number, StandIn>(),
    /** Set: every node-pty spawn throws (P6 on another machine's usual way), each counted. */
    failSpawn: false,
    /** Set: the stand-in providers cannot build a launch (P6 on this computer), each counted. */
    failLaunch: false,
    failures: 0,
    /** Set: the helper on another machine declines the tab's start (its setting off), so it takes the usual way. */
    declineRemote: false,
    /** Each holder end held for the test, opened when the test reports its exit (or at the test's end). */
    gates: [] as Array<() => void>,
    make: (file: string, args: string[]): StandIn => {
      if (state.failSpawn) { state.failures++; throw new Error('the stand-in terminal could not be started (P6)') }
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
/** The account a P4.2 start runs on (its folder is this test's own). */
const PROFILE = 'ledgerprofile01'
vi.mock('../../../src/main/account-profiles', async (importOriginal) => {
  const nodePath = await import('node:path')
  return {
    ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
    isValidProfileId: (id: unknown) => id === PROFILE,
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
    markPtySessionAlive: (id: string) => { if (h.throwAlive === id) throw new Error('injected at markPtySessionAlive'); h.marks.set(id, true); return real.markPtySessionAlive(id) },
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
const { spawnPty, killAllPty, gracefulExitAllPty, beginSpawnPreparation, writePty, endAgentRunsInFolder, isSessionWritable, isSessionLiveOrStarting, getActivePtySessionIds } = pm
const { isPtySessionLive } = await import('../../../src/main/session-registry')
const { sessionStoresForTest, sessionRunForTest, SESSION_STORE_NAMES } = await import('../../../src/main/sessions/launch-bindings')
const { heldKeys } = await import('../../../src/main/sessions/session-directory')
type Fact = keyof typeof SESSION_STORE_NAMES
const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const { SessionHelperManager, setSessionHelper } = await import('../../../src/main/session-helper/manager')
const { heldAgentSessionId, isAbsoluteFor } = await import('../../../src/main/session-helper/protocol')
const { composeProviders } = await import('../../../src/main/providers/compose')
const { registerProviderPackage, tryGetProviderPackage, _resetProviderRegistryForTest } = await import('../../../src/main/providers/core')
const { PROVIDER_IDS, DEFAULT_PROVIDER_ID } = await import('../../../src/shared/providers')
const { ptyDataChannel } = await import('../../../src/shared/ipc-channels')
const { setRemoteHelperDeps, remoteTabStoresForTest } = await import('../../../src/main/remote-helper')
const { remoteSessionId, remoteEndingForTest } = await import('../../../src/main/remote-helper/session')
const { helperHookStoresForTest, helperHookEvent, endHelperHooks, startHookSignals } = await import('../../../src/main/session-signals/hooks')
const { setGateway } = await import('../../../src/main/hooks')
const { RING_BUFFER_CAP } = await import('../../../src/main/hooks/hooks-types')
const { identityStoresForTest, noteRemoteSessionProfile } = await import('../../../src/main/claude-account-identity')
const { remoteReviewTarget } = await import('../../../src/main/remote-helper/review-sessions')
const { dropResumeAtFreshStart } = await import('../../../src/main/fresh-conversation')
const { noteProfileRefreshInFlight } = await import('../../../src/main/profile-consumers')
const { WatchdogManager, setWatchdogManagerForTest } = await import('../../../src/main/watchdog/watchdog-manager')
const { remoteHelperWatchdog } = await import('../../../src/main/watchdog/remote-helper-tab')
const { FakeSsh, result } = await import('../remote-helper/fake-ssh')
const { FakeHelper, FakeHolder } = await import('../main/session-helper-fake-holder')
type Holder = InstanceType<typeof FakeHolder>

const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
const named = (shape: string): string => shape.replace('{w}', SECOND).replace('{W}', SECOND.charAt(0).toUpperCase() + SECOND.slice(1))

// ---------------------------------------------------------------------------
// Classes: part 1's (teardown-ledger.test.ts CLASS, held to the same facts below) and this file's.
// ---------------------------------------------------------------------------

type Klass = 'run' | 'input' | 'killTail' | 'kept' | 'gone' | 'end' | 'start' | 'restart' | 'bounded' | 'close' | 't1' | 'never'
const CORE: Record<Fact, Klass> = {
  ptySessions: 'run', launchPendingSessions: 'input', pendingWrites: 'input', recentWrites: 'input', shellOnlyProfileHolds: 'run',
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
    // S2.10: the held session's record (manager.ts launchRecords): made at its launch, let go of as its terminal begins
    // to end (its driver's ending: dropLaunchRecord), at the kill or the exit; and its look on one turn (recordsDue).
    launchRecords: 'run', recordsDue: 'run',
    // The app's saved tabs: rewritten at each save, never by an ending (S2.10: each one's entry too).
    savedTabs: 'bounded', savedTabAccounts: 'bounded', savedTabEntries: 'bounded',
    // An agent respawn's clear of the earlier holder of its id (manager.ts clearAgent): from the respawn until that
    // holder has ended (P3.1, P4.1 read it held, then let go).
    agentClears: 'gone',
    // The adoption surface: no session here holds any of it. Each is asserted not added at every read (an ending that
    // wrongly ADDED one would fail); none is counted as proved, since no ending here could release one.
    keptForTabs: 'never', released: 'never', reclaimed: 'never', adoptable: 'never', keepers: 'never', bindings: 'never',
    agentsNotCleared: 'never',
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
    lastPath: 'close', restoredTabs: 'close', keptOn: 'close', keptShown: 'close', clockShown: 'close', conversations: 'close',
    // The account a helper tab's session is open on (claude-account-identity.ts): T5's clearClaudeAccount.
    'identity remoteProfileBySession': 'end',
    // A review on its machine (remote-helper/review-sessions.ts): T3's unbindLaunchRegistrations, at the kill or the end.
    'review target': 'run',
  },
}
function prefixed(p: string, r: Readonly<Record<string, boolean>>): Record<string, boolean> {
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [`${p}${k}`, v]))
}

/** The points an ending fires (part 2's, less the ones only its neighbours read). `io`: a write error dropped the run's
 *  entry; `land`/`cancel`: a pending start landed or was cancelled; `mintUndone`: a failed launch dropped its own token;
 *  `ownKill`: a quit closed a terminal the app started no CLI in by its own kill (pty-manager.ts gracefulExitPty, no
 *  endLiveRun), which for a tab on another machine is the remote wrapper's kill; `usual`: a start on another machine took
 *  the usual SSH path, which lets go of the conversation kept for the tab (remote-helper/index.ts usualPath). */
type Point = 'kill' | 'gone' | 'end' | 'land' | 'cancel' | 'mintUndone' | 'ownKill' | 'usual'
interface At { fired: ReadonlySet<Point>; close: boolean; t1: boolean }
function releases(k: Klass, at: At): boolean {
  const f = at.fired
  switch (k) {
    case 'run': return f.has('kill') || f.has('end')
    // The run's own input (plan S2.4): it goes with the run, so a write error (P8) lets it go too.
    case 'input': return f.has('kill') || f.has('end')
    case 'killTail': return f.has('kill')
    case 'kept': return f.has('kill')
    case 'gone': return f.has('gone')
    case 'end': return f.has('end')
    case 'start': return f.has('land') || f.has('cancel')
    case 'restart': return f.has('end') || f.has('land')
    case 'bounded': return false
    case 'close': return at.close
    case 't1': return at.t1
    case 'never': return false
  }
}
/** P8: a write error drops the run entry (its input goes with it: class input), and nothing else. P6: a launch that
 *  fails after minting its token drops it. */
const MINT_UNDONE = new Set<string>(['gatewayTokens'])
/** The remote wrapper's own kill (remote-helper/index.ts, its kill wrapper). */
const OWN_KILL = new Set<string>(['remote openTabs', 'remote startedThroughHelper'])
/** The usual SSH path's own rule (remote-helper/index.ts usualPath). */
const USUAL = new Set<string>(['remote conversations'])

type Snap = Record<string, boolean>
interface Keys { runs: unknown[]; leases?: unknown[]; cannot: Partial<Record<Fact, string>> }
const seenHeld = new Set<string>()
const byState = new Set<string>()
const byCall = new Set<string>()
const rowsMet = new Set<string>()
/** Facts whose release is read through another key (a WeakMap's key): never counted as proved by state. */
const THROUGH_KEY = new Set(['manager agentRoutes'])
/** S2.10: a fact the respawn makes again once its own CLI has launched (manager.ts recordsFrom, after the respawn's read): the
 *  stale read skips it, as it skips the gone class; its release at the kill and the exit is read by state. */
const RELAUNCHED = new Set(['manager launchRecords'])
const byKey = new Set<string>()
let cells = 0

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
    if (klass === 'never') expect(own[k], `${fam.name} ${k} is never held here: an ending added it`).toBe(false)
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
    const released = releases(klass, at) || (at.fired.has('mintUndone') && MINT_UNDONE.has(f))
      || (at.fired.has('ownKill') && OWN_KILL.has(f)) || (at.fired.has('usual') && USUAL.has(f))
    if (released) {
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

/** The delay of a launch's line timer in pty-manager.ts (the shell's start command or launch line written, and the
 *  launch line's hold on its input released, 300 ms after the spawn). */
const LAUNCH_LINE_MS = 300
/**
 * beta.34 (FL2): `go` (a respawn, synchronous) with each timer it sets of exactly LAUNCH_LINE_MS held here instead of
 * scheduled; `release` fires them, in the order they were set. The respawn's launch line hold is let go by its own
 * timer, never by the old run's exit, so a stale read that waits for that exit on real time raced it: on a slow runner
 * the exit and its settle outlast 300 ms (605 ms for the cell on windows-11-arm, run 48660374454) and the hold reads let
 * go. Held, the hold is what the respawn left until `release`, whatever the wall time, and a stale exit that let it go
 * still reads as one. Every other timer runs as set.
 */
function holdingLaunchLineTimers<T>(go: () => T): { value: T; held: number; release: () => void } {
  const real = globalThis.setTimeout
  const held: Array<() => void> = []
  const spy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: (...a: unknown[]) => void, ms?: number, ...args: unknown[]) => {
    if (ms !== LAUNCH_LINE_MS) return real(fn, ms, ...args)
    held.push(() => { fn(...args) })
    // A handle that stands for nothing pending: the timer is held here, not scheduled.
    return real(() => {}, 0)
  }) as unknown as typeof setTimeout)
  let value: T
  try { value = go() } finally { spy.mockRestore() }
  return { value, held: held.length, release: () => { for (const f of held.splice(0)) f() } }
}

/** A stand-in program, named by an absolute path as the helper requires (protocol.ts checkLaunch); nothing runs it. */
const standIn = (name: string): string => path.join(h.root, 'bin', `stand-in-${name}.exe`)
/**
 * The manager here is a Windows helper's (its platform 'win32' below): the fake holder speaks only the Windows form of
 * the protocol (named pipes, a Windows self-test), so the program and the folder a launch names must be absolute by
 * Windows' rules (protocol.ts checkLaunch), as they always are on a Windows computer. On a macOS or Linux runner
 * pty-manager hands it that host's own paths, absolute by the host's rules only, and every launch started the usual way
 * ("the helper would refuse the program is not named by an absolute path", CI run 48735497196). A path that is not
 * absolute by Windows' rules gets the drive a Windows computer would name it under; one that is passes as it is, so on
 * Windows this changes nothing. Only what the manager is handed changes: pty-manager and the folder on the disk keep the
 * host's own paths. A real macOS or Linux computer runs its own helper (helperOs 'unix'), whose rule a path from `/` meets.
 */
const windowsNamed = (p: string): string => (isAbsoluteFor(p, 'windows') || !p.startsWith('/') ? p : `C:${p.replace(/\//g, '\\')}`)
type SpawnCall = (ctx: unknown, file: string, args: unknown, opts: { cwd?: string } | undefined) => unknown
function handWindowsPaths(m: object): void {
  for (const name of ['spawn', 'spawnAgent'] as const) {
    const real = ((m as Record<string, SpawnCall>)[name]).bind(m)
    const call: SpawnCall = (ctx, file, args, opts) => real(ctx, windowsNamed(file), args, typeof opts?.cwd === 'string' ? { ...opts, cwd: windowsNamed(opts.cwd) } : opts)
    Object.assign(m, { [name]: call })
  }
}
const cannotBuild = (): never => { h.failures++; throw new Error('the stand-in launch could not be built (P6)') }
function registerStandIns(): void {
  composeProviders()
  const real = PROVIDER_IDS.map((id) => tryGetProviderPackage(id)!)
  _resetProviderRegistryForTest()
  for (const pkg of real) {
    const own: Record<string, unknown> = pkg.id === DEFAULT_PROVIDER_ID
      ? { resolveBinary: () => ({ cmd: standIn('claude'), args: [] }), buildSpawnCommand: () => (h.failLaunch ? cannotBuild() : { cmd: standIn('shell'), args: [], env: {} }), ingestSessionTelemetry: () => ({ stop() {} }) }
      : {
        resolveBinary: () => ({ cmd: standIn('agent'), args: [] }),
        prepareSessionHooks: (sid: string) => ({ hookFile: path.join(h.root, 'hooks', sid, 'hook.json'), dispose() {} }),
        buildSpawnCommand: (o: Record<string, unknown>) => (h.failLaunch ? cannotBuild() : { cmd: standIn('agent'), args: [], env: {}, hooksInstalled: !!o[named('{w}Hooks')] }),
        ingestSessionTelemetry: () => ({ stop() {}, noteExactRollout: () => null }),
      }
    const session = Object.assign(Object.create(Object.getPrototypeOf(pkg.session) as object), pkg.session, own)
    registerProviderPackage({ ...pkg, session, capabilities: { ...pkg.capabilities, 'session.launch': { state: 'supported' } } } as never)
  }
}

interface Proc { onExit(cb: () => void): unknown; onData(cb: (d: string) => void): unknown; write(d: string): void }
interface Run { keys: Keys; exit(): void; exits(): number; proc: Proc; holder: Holder }
/** A respawn of the tab, accepted: `landed` waits for its process to run in its holder (or to be registered at all). */
interface Again { landed(): Promise<Run> }
interface Kind {
  name: string; fam: Fam; family: 'here' | 'remote'
  options(o?: { profiled?: boolean }): Record<string, unknown>
  start(id: string, o?: { profiled?: boolean }): Promise<Run>
  /** A respawn through `go` (spawnPty, or a prepared start's spawn), with the tab's options. */
  again(id: string, go: (options: Record<string, unknown>) => void, o?: { profiled?: boolean }): Again
  holds: string[]
  /** Held besides, by a start on the test's account (P4.2). */
  profiledHolds?: string[]
}
const lease = () => ({ id: 1, accountId: 'acct-ledger', providerId: SECOND, kind: 'session', ownerId: 'ledger', released: false, releases: 0, release() { this.releases++ } })
const NO_LEASE = 'its launch takes no account lease here'
const NO_CLAIM = 'its watcher claims no conversation here'
let seq = 0
const sid = (k: number, ending: string): string => `ledgerh${String(k).padStart(2, '0')}${ending.replace('.', '')}${String(++seq).padStart(10, '0')}`.slice(0, 24)

/** Hold a holder's end until the test reports its exit; returns the opener. */
function gateEnd(held: Holder): () => void {
  let open!: () => void
  held.endGate = new Promise<void>((r) => { open = r })
  h.gates.push(open)
  return open
}
/** The tab's registered process, its exit counted on it. */
function runOf(id: string, held: Holder, keys: Omit<Keys, 'runs'>): Run {
  const proc = sessionRunForTest(id) as Proc | undefined
  expect(proc, `${id}: its process is registered`).toBeDefined()
  let exits = 0
  proc!.onExit(() => { exits++ })
  const open = gateEnd(held)
  return { keys: { ...keys, runs: [proc] }, proc: proc!, holder: held, exit: () => { open(); if (held.endsAsked === 0 && held.child !== 'exited') held.exitChild(0) }, exits: () => exits }
}

/** A run through the real manager: its process the HelperPty pty-manager registered. The app's saved tabs name the tab
 *  first, as its store saves them: the manager keeps them by tab id. `prev`: the holder of the run this
 *  one replaces (a respawn's holder starts only once that one has ended: manager.ts endingFor and the plain wait). */
const savedTab = (id: string): void => { manager.noteSavedTabs([{ id, label: 'ledger tab', providerAccountId: `acct-${'0'.repeat(16)}` }]) }
async function heldRun(id: string, holderSid: string, keys: Omit<Keys, 'runs'>, prev?: Holder): Promise<Run> {
  sidOf.set(id, holderSid)
  const now = (): Holder | undefined => { const x = helper.holders.get(holderSid); return x && x !== prev ? x : undefined }
  try {
    await until(() => now()?.attached != null && now()?.launch != null, `${id}'s holder to be attached and launched`)
  } catch (err) {
    throw new Error(`${(err as Error).message}; holders ${[...helper.holders.keys()].join(',')}; wanted ${holderSid}; node-pty ${h.runs.map((r) => r.file).join(',')}; routes ${manager.routesPlain()} ${manager.routesAgents()}; state ${manager.serviceState().state}; log ${managerLog.slice(-4).join(' | ').slice(0, 600)}; told ${JSON.stringify(h.sent.filter(([c]) => c.endsWith(id)).slice(-3)).slice(0, 300)}`)
  }
  return runOf(id, now()!, keys)
}

function hereKinds(): Kind[] {
  const here = (name: string, provider: string | null, holderSid: (id: string) => string, holds: string[], extra: (o: { profiled?: boolean }) => Record<string, unknown>, profiledHolds?: string[]): Kind => {
    const keysFor = (o: Record<string, unknown>): Omit<Keys, 'runs'> => {
      const l = o[named('{w}Launch')] as { lease?: unknown } | undefined
      return l?.lease ? { leases: [l.lease], cannot: { uncertainConversations: NO_CLAIM } } : { cannot: { takenLeases: NO_LEASE, uncertainConversations: NO_CLAIM } }
    }
    return {
      name, fam: MANAGER, family: 'here', holds, ...(profiledHolds ? { profiledHolds } : {}),
      options: (o = {}) => ({ cwd: project, ...(provider === null ? { shellOnly: true, plainTerminal: true } : { provider }), ...extra(o), ...(o.profiled ? { profileId: PROFILE } : {}) }),
      async start(id, o = {}) {
        savedTab(id)
        const options = this.options(o)
        spawnPty(win, id, options as never)
        return heldRun(id, holderSid(id), keysFor(options))
      },
      again(id, go, o = {}) {
        const prev = helper.holders.get(holderSid(id))
        const options = this.options(o)
        go(options)
        return { landed: () => heldRun(id, holderSid(id), keysFor(options), prev) }
      },
    }
  }
  return [
    here('helper-here terminal', null, (id) => manager.sidFor(id),
      ['ptySessions', 'livePtySessions', 'sessionMeta', 'manager live', 'manager savedTabs', 'manager savedTabAccounts'], () => ({}), ['shellOnlyProfileHolds']),
    here('helper-here Claude Code', DEFAULT_PROVIDER_ID, (id) => heldAgentSessionId(id, DEFAULT_PROVIDER_ID as never),
      ['ptySessions', 'agentRunFolders', 'livePtySessions', 'sessionMeta', 'manager live', 'manager agentRoutes', 'manager savedTabs', 'manager savedTabAccounts'], () => ({}), []),
    here('helper-here second provider', SECOND, (id) => heldAgentSessionId(id, SECOND as never),
      ['ptySessions', 'agentRunFolders', 'livePtySessions', 'sessionMeta', 'manager live', 'manager agentRoutes', 'manager savedTabs', 'manager savedTabAccounts'],
      () => ({ [named('{w}Launch')]: { lease: lease(), executable: path.join(h.root, 'bin', 'agent'), env: { PATH: '/usr/bin' }, sessionsDir: path.join(h.root, 'realm', 'sessions') } })),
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
let holder: Holder | null = null
let store = ''
let untilEnded = false
/** Set: the next `left` hold execs on the machine wait for `gate` (a start whose first attach comes late). */
let holdGate: { gate: Promise<void>; left: number } | null = null
let ssh: InstanceType<typeof FakeSsh>
/** The late-latch rows: two starts of one tab, each to its own holder. A hold is answered with the holder made for its
 *  start (taken when it was asked), and the next bridge connects to the holder that answer named. */
const holdFor = new WeakMap<object, Holder>()
const bridgeQueue: Holder[] = []
function plugInRemote(o: { watchdog?: boolean } = {}): void {
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: process.platform,
    settings: () => ({}),
    // A declined start (h.declineRemote): the respawn's post-connect command opens a shell of its own (su -; on the NOT-YET list: the
    // usual way), as the switch off declined it until 2.1.3-beta.38. (Until 2.1.3-beta.39 it was a post-connect command on a fish login
    // shell, LEG39 PR 2, and then a saved password the app's askpass cannot run, PR 5: both start nothing or go through the helper now.)
    machines: { findByTarget: () => MACHINE, get: () => MACHINE, list: () => [MACHINE], installId: () => 'f'.repeat(32) } as never,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: () => {},
    // The app's wiring of the hook feed (ipc/remote-machines-handlers.ts): events into the feed ring, its end at the holder's.
    signals: { toolsServed: () => true, status: () => {}, event: (id: string, e: unknown) => { helperHookEvent(id, e as never, { remote: true }) }, serve: () => false, ended: (id: string) => { endHelperHooks(id) } } as never,
    // The app's Watchdog side for a helper tab (watchdog/remote-helper-tab.ts), for the late-latch rows only.
    ...(o.watchdog ? { watchdog: remoteHelperWatchdog } : {}),
  })
  const record = (x: Holder = holder!): Record<string, unknown> => {
    const r: Record<string, unknown> = { ...x.record(), endpoint: `/tmp/aicc-1000/${x.sid}-0123456789abcdef.sock` }
    if (untilEnded) { r.away = null; r.lifetime = 'until-ended' }
    return r
  }
  ssh.host = {
    answer: (c) => {
      const n = c.values[0]
      if (c.script === 'hold') {
        const x = holdFor.get(c) ?? holder!
        if (untilEnded && x.launch && !x.ended) return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 3 }
        if (o.watchdog) bridgeQueue.push(x)
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(record(x))}\n` }
      }
      if (c.script === 'list') {
        const sessions = holder!.launch && !holder!.ended ? [record()] : []
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions, removed: 0, skipped: 0 })}\n` }
      }
      if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\ndev@example.com\n` }
      if (c.script === 'reads' || c.script === 'files' || c.script === 'unsession') return { stdout: result(n, {}) }
      return { code: 1 }
    },
    bridge: () => { const x = (o.watchdog ? bridgeQueue.shift() : undefined) ?? holder!; return x.ended ? null : x.connect() },
    // A late first attach (the late-latch rows only): the `hold` answer waits for the gate (signIn is asked when the exec
    // is made, before its answer), and is the holder made for its start.
    ...(o.watchdog ? {
      signIn: async (c: { script: string }) => {
        if (c.script !== 'hold') return null
        holdFor.set(c, holder!)
        if (holdGate && holdGate.left > 0) { holdGate.left--; await holdGate.gate }
        return null
      },
    } : {}),
  }
}
const REMOTE_CAPS = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status']
const REMOTE_KEYS: Omit<Keys, 'runs'> = { cannot: { takenLeases: 'on the other machine', uncertainConversations: 'on the other machine' } }
function newHolder(id: string): Holder {
  holder = new FakeHolder(remoteSessionId(id), id, store)
  holder.caps = [...REMOTE_CAPS]
  return holder
}
function remoteKinds(): Kind[] {
  type Seeds = { hooks: boolean; conversation: boolean; fresh: boolean }
  const kind = (name: string, extra: Record<string, unknown>, o: Seeds): Kind => ({
    name, fam: REMOTE, family: 'remote',
    holds: ['ptySessions', 'livePtySessions', 'sessionMeta', 'remote openTabs', 'remote startedThroughHelper', 'remote lastPath', 'remote restoredTabs',
      ...(o.hooks ? ['remote hooks helperRings', 'remote hooks helperOverflowed', 'remote hooks helperLostLogged', 'remote promptsSeen', 'remote identity remoteProfileBySession', 'remote review target'] : []),
      ...(o.conversation ? ['remote conversations', 'remote statusModels'] : []),
      ...(o.fresh ? ['remote freshAsked'] : [])],
    options: () => ({ ssh: SSH_TAB, cols: 100, rows: 30, ...extra }),
    async start(id) {
      const held = newHolder(id)
      // A start that asks for a new conversation (fresh-conversation.ts, the spawn door's first step).
      if (o.fresh) dropResumeAtFreshStart(id, { ...this.options(), freshConversation: true })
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
      return runOf(id, held, REMOTE_KEYS)
    },
    again(id, go) {
      const held = newHolder(id)
      go(this.options())
      return { landed: async () => { await until(() => held.attached !== null && held.launch !== null, `${id} attached again`); return runOf(id, held, REMOTE_KEYS) } }
    },
  })
  return [
    kind('remote Claude Code', {}, { hooks: true, conversation: true, fresh: false }),
    kind('remote second provider', { provider: SECOND, [named('{w}Options')]: { model: 'stand-in-model', permissionsPreset: 'standard' } }, { hooks: true, conversation: false, fresh: false }),
    kind('remote terminal', { shellOnly: true }, { hooks: false, conversation: false, fresh: true }),
  ]
}

type Ending = 'P1' | 'P2' | 'P3.1' | 'P3.2' | 'P3.3' | 'P4.1' | 'P4.2' | 'P5' | 'P6' | 'P7.1' | 'P7.2' | 'P7.3' | 'P8' | 'P9'
const ENDINGS: Ending[] = ['P1', 'P2', 'P3.1', 'P3.2', 'P3.3', 'P4.1', 'P4.2', 'P5', 'P6', 'P7.1', 'P7.2', 'P7.3', 'P8', 'P9']
/** The kind-by-ending cells this file does not drive, each with why (the matrix the guard prints). */
const NOT_DRIVEN: Array<{ kinds: RegExp; ending: Ending; why: string }> = [
  { kinds: /^remote /, ending: 'P4.2', why: 'a profile refresh parks only a launch on this computer (pty-manager.ts deferSpawnUntil is called in the local branch alone): a tab on another machine never parks on one' },
  { kinds: /second provider$/, ending: 'P4.2', why: 'its account is its lease, not a profile: no profile refresh parks it (part 2 skips its node-pty kinds the same way)' },
  // 2.1.3-beta.39 (lane LEG39, PR 5): the last shape a Terminal only tab kept on the usual path (a saved password the app's askpass cannot run) is lifted: it starts nothing and says why.
  { kinds: /^remote terminal$/, ending: 'P6', why: 'a Terminal only tab on another machine goes through the helper only: a start the helper cannot take starts nothing and says why (remote-helper/index.ts startsNothing, a notice terminal), and no shape of its own is left on the usual path (a post-connect command that opens a shell is for an agent tab, never a Terminal only tab), so its spawn never fails' },
  { kinds: /^remote second provider$/, ending: 'P6', why: 'its provider runs on another machine through the helper only: a start the helper cannot take starts nothing and says why (remote-helper/index.ts startsNothing, a notice terminal), so its spawn never fails' },
]
const notDriven = (kind: string, ending: Ending): string | undefined => NOT_DRIVEN.find((x) => x.ending === ending && x.kinds.test(kind))?.why
const driven = new Set<string>()
/** The holes this file meets, each an exception row with its id. */
interface Hole { id: string; row: string; why: string }
// S2.6 flipped H4 (remote: the output after a write error reached the tab): a write error ends the run, and every helper
// output site asks isCurrent, as this computer's does.
const HOLES: Hole[] = []
const holesSeen = new Set<string>()

/** S2.6 H1: the run keys a start of each kind holds (session-directory.ts; a launch through the helper on this computer
 *  is a launch here, and takes the same keys as one through node-pty). */
const RUN_KEYS_HELD: Record<string, string[]> = {
  'helper-here terminal': [],
  'helper-here Claude Code': ['accountCapture', 'accountWatch', 'launchFiles', 'gatewayToken'],
  'helper-here second provider': ['gatewayToken'],
  'remote Claude Code': [], 'remote second provider': [], 'remote terminal': [],
}

/** S2.6 H1 through the helper on this computer: an agent tab Restarted as a terminal (another kind, which takes none of
 *  its keys again). The old run's exit, after the terminal's start, lets go of the keys still its own. */
async function restartedAsTerminal(kind: Kind): Promise<void> {
  const id = sid(1, 'H1')
  const run = await kind.start(id)
  expect(heldKeys(id), 'its keys').toEqual(RUN_KEYS_HELD[kind.name])
  ipcKill(id, 'restart')
  const terminal = hereKinds()[0]
  savedTab(id)
  const next = terminal.again(id, (o) => { spawnPty(win, id, o as never) })
  run.exit()
  await until(() => run.exits() > 0, `${id}'s old exit`)
  await next.landed()
  expect(heldKeys(id), 'the old run\'s keys are let go of; the terminal takes none').toEqual([])
  expect(h.sent.filter(([ch]) => ch === `pty:exit:${id}`), 'a stale exit tells the tab nothing').toEqual([])
}

/** S2.6 H3 through the helper: a start that throws after its process was adopted (here at its last statement, its mark
 *  as live) ends that process and the session (pty-manager.ts failAdoptedRun, the same catch as a node-pty start's:
 *  holes.test.ts drives every statement there). The error reaches the caller; the tab is told once; nothing of the
 *  session stays live, and its holder's session ends. */
async function throwsAfterAdoption(kind: Kind, k: number): Promise<void> {
  const id = sid(k, 'H3')
  if (kind.family === 'here') savedTab(id)
  else newHolder(id)
  h.throwAlive = id
  try {
    expect(() => spawnPty(win, id, kind.options() as never), 'the error reaches the caller').toThrow('injected at markPtySessionAlive')
  } finally { h.throwAlive = null }
  expect(isSessionLiveOrStarting(id), 'main holds no run and no start of it').toBe(false)
  expect(isPtySessionLive(id), 'the session is not live').toBe(false)
  expect(h.sent.filter(([ch]) => ch === `pty:exit:${id}`).map(([, d]) => d), 'the tab is told once').toEqual([-1])
  expect(heldKeys(id), 'no key').toEqual([])
  await until(() => { const r = kind.fam.read(id); return !r.live && !r.endings && !r.sessionEndings }, `${id}'s holder to end`)
  expect(h.sent.filter(([ch]) => ch === `pty:exit:${id}`), 'still told once').toHaveLength(1)
}

async function drive(kind: Kind, k: number, ending: Ending): Promise<void> {
  const id = sid(k, ending)
  h.tabCalls.length = 0
  const profiled = ending === 'P4.2'
  let run = await kind.start(id, { profiled })
  // S2.6 H1: the run keys each kind holds (RUN_KEYS_HELD). A tab on another machine holds none: its start breaks out of
  // the SSH branch (pty-manager.ts sshBranch) before a launch here acquires any; what its run holds is the helper's
  // own, let go of by its ending (forgetRemoteHelperTab), the cells below.
  const keysHeld = heldKeys(id)
  expect(keysHeld, `${kind.name}: its run keys`).toEqual(RUN_KEYS_HELD[kind.name])
  let before = snap(id, run.keys, kind.fam)
  for (const f of [...kind.holds, ...(profiled ? kind.profiledHolds ?? [] : [])]) expect(before[f], `${kind.name} holds ${f} before ${ending}`).toBe(true)
  const at = (fired: Point[], o: Partial<At> = {}): At => ({ fired: new Set(fired), close: false, t1: false, ...o })
  const exited = async (r: Run = run): Promise<void> => { r.exit(); await until(() => r.exits() > 0, `${id}'s exit`) }
  /** Its holder's session has ended (no terminal of the id runs through the helper, no ending is pending). */
  const settled = async (): Promise<void> => { await until(() => { const r = kind.fam.read(id); return !r.live && !r.endings && !r.sessionEndings }, `${id}'s holder to end`) }
  /** The old holder's ending has settled (a respawn's terminal runs under the same id). */
  const oldSettled = async (): Promise<void> => { await until(() => { const r = kind.fam.read(id); return !r.endings && !r.sessionEndings }, `${id}'s old ending to settle`) }
  const exitSent = (): unknown[] => h.sent.filter(([ch]) => ch === `pty:exit:${id}`).map(([, d]) => d)
  const read = (r: Run = run): Snap => snap(id, r.keys, kind.fam)
  const ledger = (point: string, now: Snap, a: At): void => { expectLedger(kind.name, ending, point, before, now, a, kind.fam) }
  const options = kind.options({ profiled })
  const agent = options.shellOnly ? null : ((options.provider ?? DEFAULT_PROVIDER_ID) as never)
  driven.add(`${kind.name} ${ending}`)
  switch (ending) {
    case 'P1':
      await exited(); await settled()
      ledger('exited', read(), at(['gone', 'end']))
      break
    case 'P2':
      ipcKill(id)
      ledger('killed', read(), at(['kill'], { close: true, t1: true }))
      await exited(); await settled()
      ledger('exited', read(), at(['kill', 'gone', 'end'], { close: true, t1: true }))
      expect(h.tabCalls, 'a close forgets the tab and ends the session kept for it').toEqual([`forgetRemoteHelperTab ${id}`, `keptTabClosed ${id}`])
      byCall.add('a close forgets the tab and ends its kept session (T1)')
      break
    case 'P3.1':
    case 'P4.1': {
      // P3.1: a Restart; the next process is registered at once, and its holder starts only once the old one has
      // ended, so the old exit always comes after the new process (the order is the helper's own). P4.1: a Switch
      // account's respawn straight through (no renderer kill, no T1).
      if (ending === 'P3.1') ipcKill(id, 'restart')
      // The respawn's launch line timer is held until the stale read is done (holdingLaunchLineTimers).
      const launchLine = holdingLaunchLineTimers(() => kind.again(id, (o) => { spawnPty(win, id, o as never) }))
      const next = launchLine.value
      const nowKeys: Keys = { ...run.keys, runs: [sessionRunForTest(id)] }
      const respawned = snap(id, nowKeys, kind.fam)
      expect(respawned.ptySessions, `${kind.name} ${ending}: the next process is registered`).toBe(true)
      expect(respawned.restartKills, `${kind.name} ${ending}: the next spawn takes the Restart's mark`).toBe(false)
      // A launch line hold is one its own timer lets go. In a cell whose respawn holds its launch line, that timer is the
      // one held and the only one (a held timer that is not that one would hide what it does from the stale read).
      if (respawned.launchPendingSessions) expect(launchLine.held, `${kind.name} ${ending}: the respawn holds its launch line timer, and nothing else of 300 ms`).toBe(1)
      await exited()
      await oldSettled()
      const stale = snap(id, nowKeys, kind.fam)
      // The stale exit releases nothing of the session: what the respawn holds, it still holds.
      for (const [f, klass] of [...CORE_FACTS.map((x): [string, Klass] => [x, CORE[x]]), ...Object.entries(kind.fam.klass).map(([x, c]): [string, Klass] => [`${kind.fam.name} ${x}`, c])]) {
        if (klass === 'gone' || RELAUNCHED.has(f)) continue
        expect(stale[f], `${kind.name} ${ending} stale: ${f} reads as after the respawn`).toBe(respawned[f])
      }
      expect(exitSent(), `${kind.name} ${ending}: a stale exit tells the tab nothing`).toEqual([])
      expect(heldKeys(id), `${kind.name} ${ending} stale: S2.6 H1, the respawn's keys stay`).toEqual(keysHeld)
      // Its own timer now: the launch line is written and its hold let go, as the respawn goes on.
      launchLine.release()
      // A Switch has no renderer kill: no T1 (a start on another machine resets its own per-start marks, promptsSeen,
      // statusModels and the rest, so T1 is read by its call here).
      if (ending === 'P4.1') {
        expect(h.tabCalls, 'a Switch closes no tab').toEqual([])
        byCall.add('a Switch never closes a tab (T1)')
      }
      run = await next.landed()
      // An agent respawn through the real manager clears the earlier holder of its id first (manager.ts clearAgent): held
      // from the respawn, let go once that holder has ended and before the next one starts.
      if (kind.family === 'here' && agent !== null) {
        expect(respawned['manager agentClears'], `${kind.name} ${ending}: the respawn clears the earlier holder first`).toBe(true)
        expect(read()['manager agentClears'], `${kind.name} ${ending}: the clear is let go once that holder has ended`).toBe(false)
        byState.add('manager agentClears')
        rowsMet.add('P3.1, P4.1 (helper here): an agent respawn\'s clear of the earlier holder, held until it has ended')
      }
      cells++
      break
    }
    case 'P3.2':
      ipcKill(id, 'restart')
      ledger('killed', read(), at(['kill'], { t1: true }))
      await exited(); await settled()
      ledger('exited', read(), at(['kill', 'gone', 'end'], { t1: true }))
      break
    case 'P3.3':
    case 'P5': {
      // A Restart's kill, a start pending, the old exit parked on it; P3.3: the start lands; P5: the tab is closed first.
      ipcKill(id, 'restart')
      const prep = beginSpawnPreparation(win, id, agent)
      await exited(); await settled()
      const parked = read()
      expect(parked.refreshWaitSpawns, `${kind.name} ${ending}: the start is pending`).toBe(true)
      ledger('parked', parked, at(['kill', 'gone'], { t1: true }))
      expect(exitSent(), `${kind.name} ${ending}: a parked end tells the tab nothing`).toEqual([])
      if (ending === 'P5') {
        ipcKill(id)
        expect(prep.current, 'the close cancelled the pending start').toBe(false)
        ledger('closed', read(), at(['kill', 'gone', 'end', 'cancel'], { close: true, t1: true }))
        expect(exitSent(), `${kind.name} P5: the parked end tells the tab once`).toHaveLength(1)
        rowsMet.add('P5: the cancelled start\'s parked end runs once')
        byCall.add('P5: the parked end tells the tab once')
        break
      }
      const next = kind.again(id, (o) => { prep.spawn(o as never) })
      run = await next.landed()
      const landed = read()
      expect(landed.refreshWaitSpawns, `${kind.name} P3.3: the start landed`).toBe(false)
      for (const f of CORE_FACTS) if (CORE[f] === 'end' && before[f]) expect(landed[f], `${kind.name} P3.3 landed: ${f} (end) survives the landing`).toBe(true)
      expect(exitSent(), `${kind.name} P3.3: the landing ends no session`).toEqual([])
      byState.add('refreshWaitSpawns')
      cells++
      break
    }
    case 'P4.2': {
      // A Switch account onto an account whose token the usage page is refreshing: the respawn parks (pty-manager.ts
      // deferSpawnUntil), after its own kill of the run it replaces.
      let settle!: () => void
      noteProfileRefreshInFlight(PROFILE, new Promise<void>((r) => { settle = r }))
      const next = kind.again(id, (o) => { spawnPty(win, id, o as never) }, { profiled: true })
      await exited(); await settled()
      const parked = read()
      expect(parked.refreshWaitSpawns, `${kind.name} P4.2: the start is parked`).toBe(true)
      ledger('parked', parked, at(['kill', 'gone']))
      settle()
      run = await next.landed()
      const landed = read()
      expect(landed.refreshWaitSpawns, `${kind.name} P4.2: the start landed`).toBe(false)
      for (const f of CORE_FACTS) if (CORE[f] === 'end' && before[f]) expect(landed[f], `${kind.name} P4.2 landed: ${f} (end) survives the landing`).toBe(true)
      expect(exitSent(), `${kind.name} P4.2: the landing ends no session`).toEqual([])
      rowsMet.add('P4.2: the parked start lands and ends no session')
      cells++
      break
    }
    case 'P6': {
      // A respawn whose launch fails, after its own kill of the old run. On this computer the stand-in providers cannot
      // build it; on another machine the helper declines the start and the usual way's terminal cannot be started (the
      // second provider has no usual way there, and refuses at once). The old process still has to report its end.
      h.failures = 0
      if (kind.family === 'here') h.failLaunch = true
      else { h.declineRemote = true; h.failSpawn = true }
      let threw = false
      const opts = kind.options() as { ssh?: Record<string, unknown> }
      try { spawnPty(win, id, (kind.family === 'remote' ? { ...opts, ssh: { ...opts.ssh, postCommand: 'su -' } } : opts) as never) } catch { threw = true }
      h.failLaunch = false; h.failSpawn = false; h.declineRemote = false
      expect(threw, `${kind.name} P6: the respawn's spawn failed`).toBe(true)
      const minted = before.gatewayTokens === true
      const extra: Point[] = [...(minted ? ['mintUndone' as const] : []), ...(kind.family === 'remote' ? ['usual' as const] : [])]
      ledger('failed', read(), at(['kill', ...extra]))
      expect(exitSent(), `${kind.name} P6: the failed spawn sends no exit while the old process runs`).toEqual([])
      await exited(); await settled()
      ledger('exited', read(), at(['kill', 'gone', 'end', ...extra]))
      expect(exitSent(), `${kind.name} P6: the old run's exit ends the session`).toHaveLength(1)
      rowsMet.add('P6: the failed respawn leaves the old run to its exit')
      byCall.add('P6: the old run\'s exit tells the tab')
      break
    }
    case 'P7.1': {
      // A quit: the exit keys to a CLI the app started on this computer; any other terminal is closed by its own kill
      // (pty-manager.ts gracefulExitPty), which on another machine is the remote wrapper's.
      const quit = gracefulExitAllPty(5_000)
      const own: Point[] = kind.family === 'remote' ? ['ownKill'] : []
      ledger('asked', read(), at(own))
      await exited()
      await quit
      await settled()
      ledger('exited', read(), at(['gone', 'end', ...own]))
      expect(h.tabCalls, 'a quit never closes a tab').toEqual([])
      byCall.add('a quit or a sweep never closes a tab (T1)')
      break
    }
    case 'P7.2':
    case 'P7.3':
      if (ending === 'P7.2') await gracefulExitAllPty(100)
      else killAllPty()
      ledger('killed', read(), at(['kill']))
      await exited(); await settled()
      ledger('exited', read(), at(['kill', 'gone', 'end']))
      expect(h.tabCalls, 'a sweep never closes a tab').toEqual([])
      byCall.add('a quit or a sweep never closes a tab (T1)')
      break
    case 'P8': {
      // A write error: the run entry is dropped with its input, the terminal is not ended, and nothing else goes. A
      // terminal through the helper never throws on a write; the error is injected on the registered terminal (as part
      // 2's stand-in does).
      await until(() => !read().launchPendingSessions, `${id}'s launch line hold to end`)
      before = read()
      const arrived: string[] = []
      run.proc.onData((d) => { arrived.push(d) })
      run.proc.write = () => { throw Object.assign(new Error('broken pipe'), { code: 'EPIPE' }) }
      writePty(id, 'after the break\r')
      ledger('io-ended', read(), at(['kill']))
      expect(read().ptySessions, 'a write error ends the run (S2.6 H4)').toBe(false)
      // Its output after the error: through pty-manager's own output site on this computer, which asks whether the run is
      // still the session's; on another machine the helper's own site, which asks its `over`.
      run.holder.output('late output after the break\r\n')
      await until(() => arrived.join('').includes('late output after the break'), `${id}'s late output to arrive`)
      const sentLate = h.sent.some(([ch, d]) => ch === ptyDataChannel(id) && String(d).includes('late output after the break'))
      expect(sentLate, `${kind.name} P8: the output of the run a write error ended is not sent`).toBe(false)
      rowsMet.add(kind.family === 'remote' ? 'P8: the ended run\'s output is not sent on another machine' : 'P8: the ended run\'s output is not sent on this computer')
      byCall.add('P8: the ended run\'s output, as the window was sent it')
      await exited(); await settled()
      ledger('exited', read(), at(['kill', 'gone', 'end']))
      expect(exitSent(), `${kind.name} P8: the run a write error ended: its exit is the session's end`).toHaveLength(1)
      rowsMet.add('P8: the run a write error ended: its exit is the session\'s end')
      break
    }
    case 'P9': {
      // The help folder is rebuilt: every agent run in it is ended (a kill with no reason) and waited for.
      const ending9 = endAgentRunsInFolder(project, 3_000)
      if (!before.agentRunFolders) {
        expect(await ending9, 'nothing runs in the folder to wait for').toBe(true)
        ledger('untouched', read(), at([]))
        rowsMet.add('P9: a tab with no agent run in the folder is not ended')
        break
      }
      ledger('killed', read(), at(['kill']))
      await exited()
      expect(await ending9, 'the run ended within the bound').toBe(true)
      await settled()
      ledger('exited', read(), at(['kill', 'gone', 'end']))
      rowsMet.add('P9: an agent run in the folder is ended and waited for')
      break
    }
  }
}

beforeAll(async () => {
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'teardown-ledger-h-')))
  project = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'teardown-ledger-h-project-')))
  for (const d of [path.join(h.root, 'bin'), path.join(h.root, 'home', '.claude'), path.join(h.root, 'install'), path.join(h.root, 'profiles', PROFILE)]) fs.mkdirSync(d, { recursive: true })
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
/** Each test's end: every held end opened, every process swept; the flags put back. */
function openAll(): void {
  for (const open of h.gates.splice(0)) open()
  h.failLaunch = false; h.failSpawn = false; h.declineRemote = false
}

function cellsFor(kinds: Kind[], first: number): void {
  kinds.forEach((kind, k) => {
    for (const ending of ENDINGS) {
      if (notDriven(kind.name, ending)) continue
      it(`${kind.name}, ${ending}`, async () => { await drive(kind, first + k, ending) }, 20_000)
    }
  })
}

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
    handWindowsPaths(manager)
    await manager.start({ atStartup: true, plain: true, agents: true })
    await until(() => manager.serviceState().state === 'ready', 'the helper to be ready')
    setSessionHelper(manager)
  })
  afterAll(async () => {
    setSessionHelper(null)
    await Promise.race([Promise.resolve(manager.shutdown()), new Promise((r) => setTimeout(r, 3000))])
  })
  afterEach(async () => {
    openAll()
    killAllPty()
    for (const held of helper.holders.values()) if (held.endsAsked === 0 && held.child !== 'exited') held.exitChild(0)
    openAll()
    await new Promise((r) => setTimeout(r, 30))
    h.runs.length = 0
    expect(h.otherChildren).toEqual([])
  })
  cellsFor(hereKinds(), 0)
  for (const kind of hereKinds()) it(`S2.6 H3: ${kind.name}, a throw after its adoption ends its process and the session`, () => throwsAfterAdoption(kind, 0))
  for (const kind of hereKinds().slice(1)) it(`S2.6 H1: ${kind.name} Restarted as a terminal: its old exit lets go of its keys`, () => restartedAsTerminal(kind), 20_000)
})

describe('the session helper on another machine: the remote helper\'s marks', () => {
  beforeAll(() => { store = fs.mkdtempSync(path.join(h.root, 'holder-')); untilEnded = false; plugInRemote() })
  afterAll(() => { setRemoteHelperDeps(null) })
  afterEach(async () => {
    openAll()
    killAllPty()
    if (holder && holder.endsAsked === 0 && holder.child !== 'exited') holder.exitChild(0)
    openAll()
    await new Promise((r) => setTimeout(r, 50))
    h.runs.length = 0
    expect(h.otherChildren).toEqual([])
  })
  cellsFor(remoteKinds(), 10)
  for (const kind of remoteKinds()) it(`S2.6 H3: ${kind.name}, a throw after its adoption ends its process and the session`, () => throwsAfterAdoption(kind, 10))
})

describe('a helper tab re-attaches to the session kept for it (plan 2.5)', () => {
  beforeAll(() => { store = fs.mkdtempSync(path.join(h.root, 'holder-kept-')); untilEnded = true; plugInRemote() })
  afterAll(() => { untilEnded = false; setRemoteHelperDeps(null); openAll() })
  it('a sweep lets go of an SSH Persistent tab\'s session and keeps the tab\'s marks; its next start attaches, launches nothing, and is a run as a launch\'s is, to its close', async () => {
    const id = sid(20, 'RA')
    const held = newHolder(id)
    spawnPty(win, id, { ssh: PERSISTENT_TAB, cols: 100, rows: 30 } as never)
    await until(() => held.attached !== null && held.launch !== null, 'the first start attached')
    const first = sessionRunForTest(id) as { onExit(cb: () => void): unknown }
    let firstExits = 0
    first.onExit(() => { firstExits++ })
    const keys: Keys = { ...REMOTE_KEYS, runs: [first] }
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
    // Its close: the run's facts and the tab's marks go; its exit is the session's end. A close of a tab kept until it is
    // ended lets go of its session there (remote-helper/session.ts killNow, inner.release()): no end is asked of the holder,
    // so no held end can delay the exit, which is reported within the close. The kill-time read and the exit-time read are
    // the one read below.
    let exits = 0
    again.onExit(() => { exits++ })
    const asked = held.endsAsked
    ipcKill(id)
    expect(exits, 'its exit is reported within the close').toBe(1)
    expect(held.endsAsked, 'the close let go of the kept session: no end asked').toBe(asked)
    rowsMet.add('re-attach: a close lets go of the kept session, its exit within the close')
    await until(() => !remoteEndingForTest(remoteSessionId(id)), 'its ending settled')
    expectLedger('re-attached', 'P2', 'exited', attached, snap(id, keys2, REMOTE), { fired: new Set(['kill', 'gone', 'end']), close: true, t1: true }, REMOTE)
    rowsMet.add('re-attach: a kept session attached to is a run')
  }, 30_000)
})

describe('the late latch on another machine: a first attach after a Restart arms no Watchdog', () => {
  let watchdog: InstanceType<typeof WatchdogManager>
  beforeAll(() => {
    store = fs.mkdtempSync(path.join(h.root, 'holder-latch-'))
    untilEnded = false
    watchdog = new WatchdogManager({ getWindow: () => null, isSessionAlive: () => true, send: () => {} } as never)
    setWatchdogManagerForTest(watchdog)
    plugInRemote({ watchdog: true })
  })
  afterAll(() => { setRemoteHelperDeps(null); setWatchdogManagerForTest(null) })
  afterEach(async () => {
    holdGate = null
    openAll()
    killAllPty()
    if (holder && holder.endsAsked === 0 && holder.child !== 'exited') holder.exitChild(0)
    openAll()
    await new Promise((r) => setTimeout(r, 50))
    h.settings = {}
  })
  /** A Claude Code tab on the machine whose first `hold` answer waits: its first attach comes when the gate opens. */
  const lateStart = (id: string): { held: Holder; open(): void } => {
    let open!: () => void
    holdGate = { gate: new Promise<void>((r) => { open = r }), left: 1 }
    bridgeQueue.length = 0
    h.settings = { watchdog: { enabled: true } }
    const held = newHolder(id)
    spawnPty(win, id, { ssh: SSH_TAB, cols: 100, rows: 30 } as never)
    return { held, open }
  }

  it('control: the same start, not restarted, arms its Watchdog at its first attach', async () => {
    const id = sid(21, 'LC')
    const { held, open } = lateStart(id)
    await until(() => ssh.calls.some((c) => c.script === 'hold'), 'its hold asked')
    await new Promise((r) => setTimeout(r, 50))
    expect(watchdog.isActive(id), 'not before its first attach').toBe(false)
    open()
    await until(() => held.attached !== null && held.launch !== null, 'its first attach')
    await until(() => watchdog.isActive(id), 'its Watchdog armed')
    rowsMet.add('late latch (remote) control: a first attach arms the Watchdog')
  }, 20_000)

  it('the old start\'s first attach, arriving after a Restart, does not arm the new run\'s Watchdog', async () => {
    const id = sid(22, 'LL')
    const old = lateStart(id)
    await until(() => ssh.calls.some((c) => c.script === 'hold'), 'its hold asked')
    await new Promise((r) => setTimeout(r, 50))
    expect(watchdog.isActive(id), 'not before its first attach').toBe(false)
    // Restart: the old terminal is killed before its first attach, and the next run (a terminal on the machine, which
    // never arms one of its own: its arm stops any Watchdog of the id, watchdog-manager.ts startWatchdog) comes up; only
    // then is the old start's hold answered, so an arm from it would outlive the next run's.
    ipcKill(id, 'restart')
    const next = newHolder(id)
    spawnPty(win, id, { ssh: SSH_TAB, cols: 100, rows: 30, shellOnly: true } as never)
    await until(() => next.attached !== null && next.launch !== null, 'the next run attached')
    expect(watchdog.isActive(id), 'the next run, a terminal, arms none').toBe(false)
    old.open()
    await new Promise((r) => setTimeout(r, 300))
    // Its hold is answered with its own holder: it ends that holder (its tab killed it), and attaches to nothing there.
    expect(watchdog.isActive(id), 'the old start\'s late first attach armed nothing').toBe(false)
    expect(old.held.launch, 'the old start launched nothing in its holder').toBeNull()
    expect(next.requests.filter((r) => r.t === 'term.launch').length, 'the next run launched once').toBe(1)
    rowsMet.add('late latch (remote): an old start\'s first attach after a Restart arms nothing')
    byState.add('late latch (remote watchdog entries)')
  }, 20_000)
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
  'manager recordsDue': 'a look on one turn of the microtasks (manager.ts recordDue): emptied on that turn, before any read here',
}
const ROWS = [
  're-attach: a kept session attached to is a run', 're-attach: a close lets go of the kept session, its exit within the close',
  'P3.1, P4.1 (helper here): an agent respawn\'s clear of the earlier holder, held until it has ended',
  'P4.2: the parked start lands and ends no session', 'P5: the cancelled start\'s parked end runs once', 'P6: the failed respawn leaves the old run to its exit',
  'P8: the run a write error ended: its exit is the session\'s end', 'P8: the ended run\'s output is not sent on this computer',
  'P8: the ended run\'s output is not sent on another machine',
  'P9: a tab with no agent run in the folder is not ended', 'P9: an agent run in the folder is ended and waited for',
  'late latch (remote) control: a first attach arms the Watchdog', 'late latch (remote): an old start\'s first attach after a Restart arms nothing',
]

describe('the acquisition guard, helpers', () => {
  it('every fact was held at some point, or is listed with why; every cell is driven or listed; the counts are printed', () => {
    // This file's own families. Part 1's 40 facts are guarded by part 1's acquisition guard; here each kind's are held to
    // their classes, and the count held here is printed.
    const facts = [...Object.keys(MANAGER.klass).map((k) => `manager ${k}`), ...Object.keys(REMOTE.klass).map((k) => `remote ${k}`)]
    const coreHeld = CORE_FACTS.filter((f) => seenHeld.has(f)).length
    const never = Object.keys(MANAGER.klass).filter((k) => MANAGER.klass[k] === 'never').map((k) => `manager ${k}`)
    const neverHeld = facts.filter((f) => !seenHeld.has(f) && !never.includes(f) && NOT_HELD[f] === undefined)
    expect(neverHeld, 'never held: the ledger would pass them vacuously').toEqual([])
    expect(never.filter((f) => seenHeld.has(f)), 'a fact asserted never held was held').toEqual([])
    // The header and the fragment say seven, and say agentClears is not one of them (it is class gone).
    expect([...never].sort(), 'the never-held facts are the manager\'s seven adoption-surface facts, not agentClears').toEqual(
      ['keptForTabs', 'released', 'reclaimed', 'adoptable', 'keepers', 'bindings', 'agentsNotCleared'].map((k) => `manager ${k}`).sort())
    for (const r of ROWS) expect(rowsMet.has(r), `row "${r}" was never met`).toBe(true)
    for (const x of HOLES) expect(holesSeen.has(x.id) && /^H\d+$/.test(x.id) && x.why.length > 10, `hole row ${x.id} (${x.row}) was never met or has no id`).toBe(true)
    // The matrix: every kind by every ending, driven here or listed with why (and never both).
    const kinds = [...hereKinds(), ...remoteKinds()].map((k) => k.name)
    const matrix: string[] = []
    for (const kind of kinds) {
      const row: string[] = []
      for (const ending of ENDINGS) {
        const why = notDriven(kind, ending)
        const met = driven.has(`${kind} ${ending}`)
        expect(met !== (why !== undefined), `${kind} ${ending}: driven here, or listed with why, and never both`).toBe(true)
        if (why) expect(why.length, `${kind} ${ending}: its why`).toBeGreaterThan(10)
        row.push(`${ending}${met ? '' : ' (not driven)'}`)
      }
      matrix.push(`${kind}: ${row.join(', ')}`)
    }
    process.stderr.write(`[teardown-ledger helpers] matrix (${kinds.length} kinds by ${ENDINGS.length} endings; ${driven.size} driven, ${kinds.length * ENDINGS.length - driven.size} not, each with why):\n  ${matrix.join('\n  ')}\n`)
    process.stderr.write(`[teardown-ledger helpers] cells ${cells}; facts ${facts.length} of the manager and the remote helper, and part 1's ${CORE_FACTS.length} (${coreHeld} held here); ${byState.size} proved by state, ${byKey.size} through its key, ${byCall.size} by call; exceptions by id: ${HOLES.map((x) => `${x.id} ${holesSeen.has(x.id) ? 1 : 0}`).join(', ')}; never held, asserted not added ${never.length}; never held, with why ${Object.keys(NOT_HELD).length}\n`)
  })
})
