/**
 * beta.33 S2.1.1 (planning #307 phase 3, part 1): the teardown ledger.
 *
 * What pty-manager.ts holds for a session, read as real state, after each way
 * the session ends. The 40 facts are its module-level stores (35 since
 * beta.34 S2.2, 32 since S2.4), the tab record's four in the session directory
 * (the run, the pending start, the Restart mark and the live mark), its run's
 * input since S2.4 (the launch line's hold, the writes held behind it, the
 * last submitted write), each under the name it had as a store, and the
 * session registry's meta entry (launch-bindings.ts
 * sessionStoresForTest; a store of the second provider's is named there with
 * that provider's word dropped). Each fact has a lifetime class, and the
 * points an ending fires say which classes it releases: a fact whose class
 * was released must read false, one held before whose class was not must
 * still read true. A hole is an exception row carrying its id (HOLES): the
 * fact is asserted STILL held there, so the fix that closes it flips the row.
 * A fact the reader cannot answer fails: a keyed fact (a process, a lease, a
 * conversation) asked with no key, a missing list or an empty one, answers null,
 * and a tab that cannot hold such a fact says why (Keys.cannot). Five public
 * answers are checked against an independent signal: isSessionWritable,
 * isSessionLiveOrStarting and getActivePtySessionIds against the PTY map,
 * isPtySessionLive against the calls that set the live mark and against the
 * reader (which reads the directory's record since S2.2), and
 * the PTY integrity count's reset or end.
 *
 * Tab kinds (11): this computer through node-pty (terminal, Claude Code, the
 * second provider), the same three through the session helper on this
 * computer (a fake manager), legacy SSH (Claude Code, terminal), and a tab
 * through the helper on another machine (Claude Code, the second provider,
 * terminal). Endings (8): P1, P2, P3.1, P3.2, P3.3, P7.1, P7.2, P7.3 (the
 * plan's section 1.4 table). The real pty-manager, launch bindings, session
 * registry and pty:kill handler; node-pty, electron and the app's neighbours
 * faked; nothing is started.
 *
 * This file names no provider by its word (the WP1 gate, P13): the second
 * provider is the one PROVIDER_IDS lists after the default, and the few
 * names pty-manager.ts still spells with it are built from its id (named()).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { parse } from '@babel/parser'

interface StandIn {
  file: string; args: string[]; writes: string[]; kills: number
  feed(d: string): void
  /** Its process ends by itself: every exit listener, in order. */
  exit(code?: number): void
  handle: Record<string, unknown>
}
const h = vi.hoisted(() => {
  const state = {
    root: '',
    runs: [] as StandIn[],
    /** The named calls of a teardown, in order (the order test). */
    journal: [] as string[],
    /** What the window was sent. */
    sent: [] as Array<[string, unknown]>,
    settings: {} as Record<string, unknown>,
    logging: false,
    osPlatform: null as string | null,
    /** The PTY integrity count's calls, `${call} ${id}`. */
    integrity: [] as string[],
    /** T1's two leave-alone calls, `${name} ${id}`. */
    tabCalls: [] as string[],
    execs: [] as string[],
    otherChildren: [] as string[],
    /** The registry's live mark as its callers set it, id to alive (an independent signal for the live fact). */
    marks: new Map<string, boolean>(),
    /** Stand-in pids sit above any real pid (Linux caps at 4194304), and each process table answer is by this map. */
    nextPid: 5_000_001,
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
        kill: () => { rec.kills++; state.journal.push('kill') },
        _agent: { inSocket: { on() {} } },
      }
      state.runs.push(rec)
      return rec
    },
  }
  return state
})

vi.mock('os', async (importOriginal) => {
  const real = await importOriginal<typeof import('os')>()
  return { ...real, default: { ...real, platform: () => (h.osPlatform ?? real.platform()) }, platform: () => (h.osPlatform ?? real.platform()) }
})
// The process table: a stand-in is gone once it was killed (its exit may still be unreported); nothing real is asked.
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
// No program is started: an ssh exec (a close's file removal, an End) is
// recorded and answered; anything else is recorded and refused.
vi.mock('child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('child_process')>()
  const refuse = (file: unknown): never => { h.otherChildren.push(String(file)); throw new Error('no program is started in this test') }
  return {
    ...real,
    execFile: ((file: string, args: string[], _opts: unknown, cb?: (err: Error | null, stdout: string) => void) => {
      h.execs.push(`${file} ${(args ?? []).at(-1) ?? ''}`)
      queueMicrotask(() => cb?.(null, ''))
      return { on() {}, kill() {}, unref() {} }
    }) as unknown as typeof real.execFile,
    spawn: refuse as unknown as typeof real.spawn,
    spawnSync: refuse as unknown as typeof real.spawnSync,
    execFileSync: refuse as unknown as typeof real.execFileSync,
    execSync: refuse as unknown as typeof real.execSync,
    exec: refuse as unknown as typeof real.exec,
    fork: refuse as unknown as typeof real.fork,
  }
})
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.root, getDataDirectory: () => h.root, registerSetupHandlers: () => {}, writeCliSetupPty: () => {} }))
/** A log supervisor that takes every run (the helper-here kinds index theirs). */
const SUPERVISOR = new Proxy({}, { get: (_t, k) => (k === 'then' ? undefined : () => undefined) })
vi.mock('../../../src/main/logging/logging-service', () => ({ getLogSupervisor: () => (h.logging ? SUPERVISOR : null), getTranscriptBinder: () => null }))
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../src/main/conductor-mcp-server')>()), getConductorMcpPort: () => 0 }))
vi.mock('../../../src/main/claude-cli-version', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/claude-cli-version')>()),
  ensureClaudeCliVersion: () => {},
  probeClaudeCliVersion: async () => null,
}))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => { h.journal.push('teardownVisionSession') } }))
vi.mock('../../../src/main/canvas/canvas-plugin', () => ({ ensureCanvasPlugin: () => null }))
// The Hooks gateway, listening: every launch mints its token, and a kill or an end unregisters it.
vi.mock('../../../src/main/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/hooks')>()),
  getGateway: () => ({
    status: () => ({ enabled: true, listening: true, port: 51234 }),
    registerSession: () => '0f8b6a2c-1d3e-4f50-9a61-7b2c3d4e5f60',
    unregisterSession: () => { h.journal.push('gatewayUnregister') },
  }),
  isExactBindSourceActive: () => true,
}))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => {} }))
vi.mock('../../../src/main/hooks/per-session-settings', async () => {
  const nodeFs = await import('node:fs')
  const nodePath = await import('node:path')
  const file = (name: string): string => nodePath.join(h.root, 'home', '.claude', name)
  const write = (p: string): string => { nodeFs.mkdirSync(nodePath.dirname(p), { recursive: true }); nodeFs.writeFileSync(p, '{}'); return p }
  const remove = (p: string, name: string): void => { h.journal.push(name); try { nodeFs.unlinkSync(p) } catch { /* not there */ } }
  return {
    writeLocalSessionSettings: (sid: string) => { write(file(`ccc-status-${sid}.url`)); return write(file(`settings-${sid}.json`)) },
    writeLocalSessionMcpConfig: (sid: string) => write(file(`mcp-${sid}.json`)),
    removeLocalSessionSettings: (sid: string) => remove(file(`settings-${sid}.json`), 'removeLocalSessionSettings'),
    removeLocalSessionMcpConfig: (sid: string) => remove(file(`mcp-${sid}.json`), 'removeLocalSessionMcpConfig'),
    removeLocalSessionStatusUrl: (sid: string) => remove(file(`ccc-status-${sid}.url`), 'removeLocalSessionStatusUrl'),
  }
})
vi.mock('../../../src/main/claude-account-identity', () => ({
  captureClaudeAccount: () => {}, clearClaudeAccount: () => { h.journal.push('clearClaudeAccount') }, getAccountIdentity: () => null, pushAccountIdentity: () => {},
  startWatchingAccountIdentity: () => {}, stopWatchingAccountIdentity: () => { h.journal.push('stopWatchingAccountIdentity') }, getWatchedProfileId: () => null,
}))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({
  getPtyIntegrityMonitor: () => new Proxy({}, {
    get: (_t, k) => (k === 'then' ? undefined : (id: unknown) => { if (k === 'resetSession' || k === 'endSession') { h.integrity.push(`${String(k)} ${String(id)}`); h.journal.push(String(k)) } }),
  }),
}))
vi.mock('../../../src/main/watchdog/watchdog-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/watchdog/watchdog-manager')>()),
  getWatchdogManager: () => ({ startWatchdog: () => {}, stopWatchdog: () => { h.journal.push('stopWatchdog') }, feedData: () => {}, noteRedrawTrigger: () => {}, noteResize: () => {} }),
}))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: (name: string) => (name === 'settings' ? h.settings : {}),
  readConfigChecked: (name: string) => ({ value: name === 'settings' ? h.settings : {}, outcome: 'ok' }),
  getConfigDir: () => h.root,
}))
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
  }
})
vi.mock('../../../src/main/profile-consumers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/profile-consumers')>()),
  acquireProfileConsumer: () => () => { h.journal.push('profileHoldReleased') },
  pendingProfileRefresh: () => null,
}))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => null }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: async () => ({ ok: true }) }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
// The launch bindings, each call recorded by name (the order test), then run as they are.
vi.mock('../../../src/main/sessions/launch-bindings', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>()
  const wrapped: Record<string, unknown> = {}
  for (const [name, v] of Object.entries(real)) {
    wrapped[name] = typeof v === 'function' && !name.endsWith('ForTest') ? (...a: unknown[]) => { h.journal.push(name); return (v as (...x: unknown[]) => unknown)(...a) } : v
  }
  return wrapped
})
// The registry is real (the live mark and the meta entry are read as state); its calls are recorded too (the journal, and the live mark's own).
vi.mock('../../../src/main/session-registry', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/session-registry')>()
  return {
    ...real,
    clearSessionMeta: (id: string) => { h.journal.push('clearSessionMeta'); return real.clearSessionMeta(id) },
    markPtySessionAlive: (id: string) => { h.marks.set(id, true); return real.markPtySessionAlive(id) },
    markPtySessionGone: (id: string) => { h.journal.push('markPtySessionGone'); h.marks.set(id, false); return real.markPtySessionGone(id) },
  }
})
// T1's two calls a sweep must never make, recorded (P7 leave-alone rows).
vi.mock('../../../src/main/remote-helper', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/remote-helper')>()
  return { ...real, forgetRemoteHelperTab: (id: string, restart?: boolean) => { h.tabCalls.push(`forgetRemoteHelperTab ${id}`); return real.forgetRemoteHelperTab(id, restart) } }
})
vi.mock('../../../src/main/sessions/kept-launches', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/sessions/kept-launches')>()
  return { ...real, keptTabClosed: (id: string) => { h.tabCalls.push(`keptTabClosed ${id}`); return real.keptTabClosed(id) } }
})

const pm = await import('../../../src/main/pty-manager')
const { spawnPty, killAllPty, gracefulExitAllPty, beginSpawnPreparation, writePty, getSshFlow, isSessionWritable, isSessionLiveOrStarting, getActivePtySessionIds } = pm
const { isPtySessionLive } = await import('../../../src/main/session-registry')
const { sessionStoresForTest, sessionRunForTest, lifecycleCore, SESSION_STORE_NAMES } = await import('../../../src/main/sessions/launch-bindings')
type Fact = keyof typeof SESSION_STORE_NAMES
const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const { setSessionHelper } = await import('../../../src/main/session-helper/manager')
const { composeProviders } = await import('../../../src/main/providers/compose')
const { registerProviderPackage, tryGetProviderPackage, _resetProviderRegistryForTest } = await import('../../../src/main/providers/core')
const { PROVIDER_IDS, DEFAULT_PROVIDER_ID } = await import('../../../src/shared/providers')
const { processGone } = await import('../../../src/main/process-alive')
const { setRemoteHelperDeps } = await import('../../../src/main/remote-helper')
const { remoteSessionId } = await import('../../../src/main/remote-helper/session')
const { FakeSsh, result } = await import('../remote-helper/fake-ssh')
const { FakeHolder } = await import('../main/session-helper-fake-holder')
const { entrySentinel } = await import('../../../src/shared/container-command')

/** The second provider's id, and a name pty-manager.ts spells with its word. */
const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
const Second = SECOND.charAt(0).toUpperCase() + SECOND.slice(1)
const named = (shape: string): string => shape.replace('{w}', SECOND).replace('{W}', Second)
const pmExport = <F>(shape: string): F => (pm as unknown as Record<string, F>)[named(shape)]

const RESUMED = '1b2c3d4e-0000-4000-8000-00000000a001'
/** The conversation a session's watcher claims: its own, so a fact read of it is that session's and no earlier one's. */
const claimedFor = (sessionId: string): string => `1b2c3d4e-0000-4000-8000-${createHash('sha1').update(sessionId).digest('hex').slice(0, 12)}`
const CLAUDE_RESUMED = '1b2c3d4e-0000-4000-8000-00000000a003'

// ---------------------------------------------------------------------------
// The 40 facts and their lifetime classes (plan 2.3 and 2.4).
// ---------------------------------------------------------------------------

/** When a fact is let go:
 *  - run: at a kill (endLiveRun and its cleanup) and again at the session's end;
 *  - input: the run's own input (plan S2.4: the launch line's hold, the writes
 *    held behind it, the last submitted write), let go when the run stops being
 *    the session's process: at a kill and at the session's end here, and at a
 *    write error too (part 2's P8);
 *  - killTail: at a kill's tail (T4) only; a natural exit leaves it;
 *  - kept: at a kill's tail, unless the setup mark is kept (a kill that is not
 *    a close, no tmux, no End sent: pty-manager.ts endLiveRun's keepSetupMark);
 *    never at a natural exit;
 *  - gone: when that process's exit is reported, or its grace passes;
 *  - end: at the session's end (T5), which a grace with no exit runs when the
 *    process is gone by the process table (S2.6 flipped H2);
 *  - start: when the pending start lands or is cancelled;
 *  - restart: when the next spawn of the id starts, or the session's end takes it;
 *  - bounded: never at an ending (a bounded or weak record, kept for the tab). */
type Klass = 'run' | 'input' | 'killTail' | 'kept' | 'gone' | 'end' | 'start' | 'restart' | 'bounded'
const CLASS: Record<Fact, Klass> = {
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
const FACTS = Object.keys(SESSION_STORE_NAMES) as Fact[]

/** A point an ending fires: a kill (endLiveRun), the reported exit of the
 *  process, its grace with no exit, the session's end, a pending start landing. */
type Point = 'kill' | 'gone' | 'grace' | 'end' | 'land'
interface At { fired: ReadonlySet<Point>; /** the kill was a close */ close: boolean }
function releases(k: Klass, at: At, before: Snap): boolean {
  const kill = at.fired.has('kill')
  const keepSetupMark = !at.close && before.sshSetupTargetBySession === true && before.sshTmuxWrappedBySession !== true && before.endDispatchedBySession !== true
  switch (k) {
    case 'run': return kill || at.fired.has('end')
    case 'input': return kill || at.fired.has('end')
    case 'killTail': return kill
    case 'kept': return kill && !keepSetupMark
    case 'gone': return at.fired.has('gone') || at.fired.has('grace')
    case 'end': return at.fired.has('end') || at.fired.has('grace')
    case 'start': return at.fired.has('land')
    case 'restart': return at.fired.has('end') || at.fired.has('land')
    case 'bounded': return false
  }
}

/** The holes, each an exception row with its id: at these points the fact is
 *  still held, and is asserted so. A fix flips the row. */
interface Hole { id: string; fact: Fact; kinds: RegExp; endings: RegExp; point: string; why: string }
const HOLES: Hole[] = [
  // (H2 flipped by S2.6: at the grace the killed process is gone by the process table, drive() asserts it, and the
  // session's end runs there, so the four end facts go.)
  { id: 'H10', fact: 'agentRunFolders', kinds: /./, endings: /^P7\.[23]$/, point: 'graced', why: 'a killed agent run\'s folder entry has no grace: it waits for a reported exit (endAgentRunsInFolder asks processGone at its own bound)' },
]
const holeAt = (kind: string, ending: string, point: string, fact: Fact): Hole | undefined =>
  HOLES.find((x) => x.fact === fact && x.point === point && x.kinds.test(kind) && x.endings.test(ending))

/** Facts no kind of part 1 holds at an ending, each with why (the acquisition guard). */
const NOT_HELD: Partial<Record<Fact, string>> = {
  lastResumeTarget: 'consumed by the Claude Code launch that follows its capture (pty-manager.ts takeLastResumeTarget at the launch); never held at an ending of part 1\'s kinds',
}

type Snap = Record<Fact, boolean | null>
const seenHeld = new Set<Fact>()
const holesSeen = new Set<Hole>()
/** The named rows besides the ledger's own, each met at least once (the acquisition guard). */
const rowsMet = new Set<string>()
const ROWS = ['P7 keeps the SSH targets under a setup mark', 'the lease goes when its process does', 'carry: not ended while the old run ends', 'carry: ended after its exit', 'carry: ended after the grace', 'carry: the kept conversation survives the kill']
/** The rows this file proves by a call (a spy, or a fake's count), each by name: not by state. The public answers snap() cross-checks are not counted here. */
const byCall = new Set<string>()
const viaCall = (row: string): void => { byCall.add(row) }
/** Release lines whose removal is red ONLY through a call: the fact still reads false by state, because a second release does it too (the mutant runs). */
const CALL_ONLY: Array<{ fact: Fact; line: string; via: string }> = [
  { fact: 'refreshWaitSpawns', line: 'the landing spawn\'s own clear of its wait (pty-manager.ts:2588); the spawn\'s kill at :2757 clears it again', via: 'a landing ends no session' },
  { fact: 'launchLeases', line: 'the kill\'s delete of the lease (pty-manager.ts:6847); the lifecycle unbind in the same kill\'s cleanup deletes it too (and releases the lease at once, which the call row catches)', via: 'the lease is held while its process winds down' },
]
const checked = { byState: new Set<Fact>(), cells: 0, declared: new Set<string>() }

interface Keys {
  runs: unknown[]; leases: unknown[]; conversations: string[]
  /** The keyed facts this tab can never hold, each with why: it has no key for them, so the reader answers null and the ledger reads them as not held. */
  cannot: Partial<Record<Fact, string>>
}
function snap(id: string, keys: Keys): Snap {
  const raw = sessionStoresForTest(id, { runs: keys.runs, leases: keys.leases, conversations: keys.conversations } as never) as Snap
  const s = {} as Snap
  for (const f of FACTS) {
    const why = keys.cannot[f]
    if (why) {
      expect(raw[f], `${f} is declared unholdable here (${why}), so it must have no key`).toBeNull()
      checked.declared.add(`${f}: ${why}`)
      s[f] = false
      continue
    }
    expect(raw[f], `the reader cannot answer ${f}`).not.toBeNull()
    s[f] = raw[f]
    if (raw[f]) seenHeld.add(f)
  }
  // The public answers agree with the stores they read, and the live mark with the calls that set it.
  expect(isSessionWritable(id), 'isSessionWritable').toBe(s.ptySessions)
  expect(isSessionLiveOrStarting(id), 'isSessionLiveOrStarting').toBe(s.ptySessions === true || s.refreshWaitSpawns === true)
  expect(getActivePtySessionIds().includes(id), 'getActivePtySessionIds').toBe(s.ptySessions)
  // isPtySessionLive is held against two signals: the calls that set the mark (markPtySessionAlive and markPtySessionGone,
  // recorded in h.marks), and the reader's own answer. Since S2.2 the reader reads the directory (record.live), not isPtySessionLive,
  // so this is the cross-check: a public answer left reading a set nobody writes any more differs from the directory, and fails.
  const live = isPtySessionLive(id)
  expect(live, 'isPtySessionLive against the reader').toBe(s.livePtySessions)
  expect(h.marks.get(id) === true, 'isPtySessionLive against the calls that set the live mark').toBe(live)
  return s
}

/** The ledger's rule at one point of one ending. */
function expectLedger(kind: string, ending: string, point: string, before: Snap, now: Snap, at: At): void {
  checked.cells++
  for (const f of FACTS) {
    const label = `${kind} ${ending} ${point}: ${f} (${CLASS[f]})`
    const hole = holeAt(kind, ending, point, f)
    if (releases(CLASS[f], at, before)) {
      if (hole) {
        // The hole is real here: what the session held, it still holds. Its fix flips this row.
        if (before[f]) { expect(now[f], `${label} is hole ${hole.id}: still held`).toBe(true); holesSeen.add(hole) }
      } else {
        expect(now[f], `${label} must be let go`).toBe(false)
        if (before[f]) checked.byState.add(f)
      }
    } else if (before[f]) {
      expect(now[f], `${label} must survive this ending`).toBe(true)
    }
  }
}

// ---------------------------------------------------------------------------
// The harness.
// ---------------------------------------------------------------------------

const win = { webContents: { send: (ch: string, d: unknown) => { h.sent.push([ch, d]); if (ch.startsWith('pty:exit:')) h.journal.push('pty:exit') } }, isDestroyed: () => false } as never
let killHandler: (...a: unknown[]) => unknown
/** The renderer's pty:kill (T1, then killPty): a close, or a Restart's. */
const ipcKill = (id: string, reason?: 'restart'): void => { killHandler({}, id, reason) }
let project = ''

/** The real packages, each session's launch stood in: nothing resolves or runs a CLI. */
function registerStandIns(): void {
  composeProviders()
  const real = PROVIDER_IDS.map((id) => tryGetProviderPackage(id)!)
  _resetProviderRegistryForTest()
  for (const pkg of real) {
    const own: Record<string, unknown> = pkg.id === DEFAULT_PROVIDER_ID
      ? { resolveBinary: () => ({ cmd: 'claude', args: [] }), buildSpawnCommand: () => ({ cmd: 'stand-in-shell', args: [], env: {} }), ingestSessionTelemetry: () => ({ stop() {} }) }
      : {
        resolveBinary: () => ({ cmd: 'stand-in-agent', args: [] }),
        prepareSessionHooks: (sid: string) => ({ hookFile: path.join(h.root, 'hooks', sid, 'hook.json'), dispose() {} }),
        buildSpawnCommand: (o: Record<string, unknown>) => ({
          cmd: 'stand-in-agent', args: [], env: { ...((o.realmLaunch as { env?: Record<string, string> } | undefined)?.env ?? {}) },
          hooksInstalled: !!o[named('{w}Hooks')], resumeId: RESUMED,
        }),
        // Its watcher claims a conversation it cannot be sure of, and names the rollout.
        ingestSessionTelemetry: (sessionId: string, o: { onClaim?: (c: unknown) => void; onRollout?: (r: unknown) => void; sessionsDir?: string }) => {
          o.onClaim?.({ id: claimedFor(sessionId), cwd: project, certain: false, exact: true })
          o.onRollout?.({ path: path.join(h.root, 'realm', 'sessions', 'claimed.jsonl'), sessionsDir: path.join(h.root, 'realm', 'sessions') })
          return { stop() {}, noteExactRollout: (p: string) => (p.endsWith('taken.jsonl') ? { path: p } : null) }
        },
      }
    const session = Object.assign(Object.create(Object.getPrototypeOf(pkg.session) as object), pkg.session, own)
    registerProviderPackage({ ...pkg, session, capabilities: { ...pkg.capabilities, 'session.launch': { state: 'supported' } } } as never)
  }
}

interface Run {
  keys: Keys
  /** How often its account lease was released (a kind with a lease). */
  leaseReleases?(): number
  /** How often its process's exit listener was called (a kind whose exit arrives on its own time). */
  exits?(): number
  /** Its process ends by itself, or (after a kill) its end is reported. */
  exit(): void | Promise<void>
}
interface Kind {
  name: string
  family: 'node-pty' | 'helper-here' | 'ssh' | 'helper-remote'
  /** Start the session and have it acquire what its kind acquires. */
  start(id: string): Run | Promise<Run>
  /** The spawn options, for a respawn and a prepared spawn. */
  options(): Record<string, unknown>
  /** What it holds before every ending (checked, so the harness cannot go vacuous). */
  holds: Fact[]
  /** Before a prepared spawn starts it again (a helper tab's next holder). */
  fresh?(id: string): void
}

/** An account lease the test hands the second provider's launch; it counts its releases. */
const lease = () => ({ id: 1, accountId: 'acct-ledger', providerId: SECOND, kind: 'session', ownerId: 'ledger', released: false, releases: 0, release() { this.releases++ } })
const lastRun = (): StandIn => h.runs[h.runs.length - 1]
/** A start that waits (the project gate's answer) has its process. */
const started = (id: string): Promise<void> => vi.waitFor(() => { if (!isSessionWritable(id)) throw new Error(`${id} has not started`) }, { interval: 1, timeout: 3000 })

function localKinds(family: 'node-pty' | 'helper-here'): Kind[] {
  const here = family === 'helper-here'
  return [
    {
      name: `${family} terminal`, family,
      holds: ['ptySessions', 'launchPendingSessions', 'pendingWrites', 'recentWrites', 'shellOnlyProfileHolds', 'livePtySessions', 'sessionMeta'],
      // On an account: its profile is held for the shell's life, and its start waits for the project gate.
      options: () => ({ cwd: project, shellOnly: true, plainTerminal: true, profileId: PROFILE }),
      async start(id) {
        spawnPty(win, id, this.options() as never)
        await started(id)
        const stand = lastRun()
        // Typed while its launch line is still held: buffered.
        writePty(id, 'ls\r')
        return { keys: RUN_KEYS(stand), exit: () => stand.exit(0) }
      },
    },
    {
      name: `${family} Claude Code`, family,
      holds: ['ptySessions', 'agentRunFolders', 'launchPendingSessions', 'pendingWrites', 'recentWrites', 'claudeFolders', 'claudeTranscripts', 'livePtySessions', 'sessionMeta', here ? 'indexedRuns' : 'notIndexedSessions'],
      options: () => ({ cwd: project, provider: DEFAULT_PROVIDER_ID }),
      start(id) {
        h.logging = here
        h.settings = here ? { loggingEnabled: true } : { loggingEnabled: false }
        spawnPty(win, id, this.options() as never)
        const stand = lastRun()
        writePty(id, 'hello\r')
        // Its hook names the conversation it is on.
        pm.routeHookTranscriptPath(id, path.join(os.homedir(), '.claude', 'projects', 'ledger-project', `${CLAUDE_RESUMED}.jsonl`), { attribute() {}, bind() {} })
        return { keys: RUN_KEYS(stand), exit: () => stand.exit(0) }
      },
    },
    {
      name: `${family} second provider`, family,
      holds: ['ptySessions', 'agentRunFolders', 'launchLeases', 'takenLeases', 'telemetrySources', 'hookFiles', 'hookedLaunches', 'hooksHeard', 'gatewayTokens', 'resumedById', 'refusedHookLogged',
        'lastHookRollout', 'folderSpellings', 'keptConversations', 'contextRollouts', 'uncertainConversations', 'livePtySessions', 'sessionMeta', ...(here ? ['indexedRuns'] as Fact[] : ['askSessions', 'notIndexedSessions'] as Fact[])],
      options: () => ({ cwd: project, provider: SECOND, [named('{w}Launch')]: { lease: lease(), executable: path.join(h.root, 'bin', 'agent'), env: { PATH: '/usr/bin' }, sessionsDir: path.join(h.root, 'realm', 'sessions') }, ...(here ? {} : { isAsk: true }) }),
      start(id) {
        h.logging = here
        h.settings = here ? { loggingEnabled: true, loggingConsentSeen: true, loggingConsentVersion: 99 } : { loggingEnabled: false }
        const opts = this.options()
        spawnPty(win, id, opts as never)
        const stand = lastRun()
        // Its hooks speak: a rollout it may not take (said once), then one it takes.
        const heard = pmExport<(sid: string, p: string) => boolean>('note{W}HookTranscript')
        heard(id, path.join(h.root, 'elsewhere', 'refused.jsonl'))
        heard(id, path.join(h.root, 'realm', 'sessions', 'taken.jsonl'))
        const held = (opts[named('{w}Launch')] as { lease: ReturnType<typeof lease> }).lease
        return { keys: { runs: [stand.handle], leases: [held], conversations: [claimedFor(id)], cannot: {} }, exit: () => stand.exit(0), leaseReleases: () => held.releases }
      },
    },
  ]
}

/** The fake session-helper manager: every spawn routed to it, each member it is asked for recorded. */
const helperAsked: string[] = []
/** A respawn's own launch is under way (its questions to the helper are the launch's, not the ending's). */
let inLaunch = false
const launching = async <T>(go: () => T | Promise<T>): Promise<T> => { inLaunch = true; try { return await go() } finally { inLaunch = false } }
const SSH = { username: 'dev', host: 'box.example.com', port: 2222, remotePath: '~' }
const CONTAINER = { type: 'container', engine: 'docker', container: 'ledger-test' }
const NO_LEASE = 'its launch takes no account lease: only the second provider\'s launch on this computer does'
const NO_CLAIM = 'its watcher claims no conversation: only the second provider\'s launch on this computer does'
const NOT_HERE = 'its launch runs on the other machine, which holds the lease and the claim (part 2: the neighbours)'
/** A tab on this computer that is handed no lease and claims no conversation. */
const RUN_KEYS = (stand: StandIn): Keys => ({ runs: [stand.handle], leases: [], conversations: [], cannot: { takenLeases: NO_LEASE, uncertainConversations: NO_CLAIM } })

/** Legacy SSH (node-pty runs ssh): Claude Code set up inside a container on its host (its setup mark kept past a
 *  kill that is not a close), the same left running in tmux, and a terminal whose End was sent. */
function sshKinds(): Kind[] {
  return [
    {
      name: 'ssh Claude Code', family: 'ssh',
      holds: ['ptySessions', 'sshNonceBySession', 'sshEntryNonceBySession', 'sshFlows', 'sshOscBuffers', 'sshTargetBySession', 'sshSetupTargetBySession', 'livePtySessions', 'sessionMeta'],
      options: () => ({ ssh: { ...SSH, runtime: CONTAINER } }),
      start(id) {
        spawnPty(win, id, this.options() as never)
        const stand = lastRun()
        stand.feed('dev@host:~$ ')
        getSshFlow(id)!.runPostCommand()
        vi.advanceTimersByTime(201)
        const nonce = pm._getSshEntryNonceForTest(id)!
        stand.feed(`${entrySentinel(nonce, 'IN')}\r\nroot@0a1b2c3d4e5f:/# `)
        getSshFlow(id)!.launchClaude()
        stand.feed(`${entrySentinel(nonce, 'HERE')}\r\n`)
        vi.advanceTimersByTime(301)
        // A read that ends inside a sentinel's opening: held for the next.
        stand.feed('ok \x1b]9999;')
        return { keys: RUN_KEYS(stand), exit: () => stand.exit(0) }
      },
    },
    {
      name: 'ssh Claude Code left running in tmux', family: 'ssh',
      holds: ['ptySessions', 'sshNonceBySession', 'sshFlows', 'sshTargetBySession', 'sshSetupTargetBySession', 'sshTmuxWrappedBySession', 'livePtySessions', 'sessionMeta'],
      options: () => ({ ssh: SSH }),
      start(id) {
        spawnPty(win, id, this.options() as never)
        const stand = lastRun()
        getSshFlow(id)!.launchClaude()
        vi.advanceTimersByTime(300)
        stand.feed(`setup ok ${pm._getSshNonceForTest(id)} tmux=path\r\n`)
        vi.advanceTimersByTime(1800)
        return { keys: RUN_KEYS(stand), exit: () => stand.exit(0) }
      },
    },
    {
      name: 'ssh terminal', family: 'ssh',
      holds: ['ptySessions', 'sshNonceBySession', 'sshFlows', 'sshOscBuffers', 'sshTargetBySession', 'endDispatchedBySession', 'livePtySessions', 'sessionMeta'],
      options: () => ({ ssh: SSH, shellOnly: true }),
      start(id) {
        spawnPty(win, id, this.options() as never)
        const stand = lastRun()
        stand.feed('dev@host:~$ \x1b]9999;')
        // Its End was sent (the remote session ended over a second connection).
        void pm.endSshRemote(id)
        return { keys: RUN_KEYS(stand), exit: () => stand.exit(0) }
      },
    },
  ]
}
const fakeManager = new Proxy({
  routesPlain: () => true, routesAgents: () => true, holdsFor: () => false, endingFor: () => false,
  spawn: (_ctx: unknown, file: string, args: string[]) => h.make(file, args).handle,
  spawnAgent: (_ctx: unknown, file: string, args: string[]) => h.make(file, args).handle,
  kept: new Map<string, unknown>(),
} as Record<string, unknown>, {
  get: (t, k) => {
    if (typeof k !== 'string' || k === 'then') return undefined
    helperAsked.push(inLaunch ? `launch:${k}` : k)
    return k in t ? t[k] : () => undefined
  },
})

let seq = 0
const sid = (kind: number, ending: string): string => `ledger${String(kind).padStart(2, '0')}${ending.replace('.', '')}${String(++seq).padStart(10, '0')}`.slice(0, 24)

/** Each ending, driven on a started session; the ledger checked at its points. */
type Ending = 'P1' | 'P2' | 'P3.1' | 'P3.2' | 'P3.3' | 'P7.1' | 'P7.2' | 'P7.3'
const ENDINGS: Ending[] = ['P1', 'P2', 'P3.1', 'P3.2', 'P3.3', 'P7.1', 'P7.2', 'P7.3']
const GRACE = 6_000

async function until(ok: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

async function drive(kind: Kind, kindNo: number, ending: Ending): Promise<void> {
  const id = sid(kindNo, ending)
  const fake = kind.family !== 'helper-remote'
  const tick = (ms: number): Promise<unknown> => (fake ? vi.advanceTimersByTimeAsync(ms) : new Promise((r) => setTimeout(r, ms)))
  h.integrity.length = 0
  h.tabCalls.length = 0
  const run = await kind.start(id)
  const keys = run.keys
  const before = snap(id, keys)
  // The harness still acquires what the kind acquires (no ending passes on a session that held nothing).
  for (const f of kind.holds) expect(before[f], `${kind.name} holds ${f} before ${ending}`).toBe(true)
  const askedFrom = helperAsked.length
  const at = (fired: Point[], close = false): At => ({ fired: new Set(fired), close })
  const integrity = (): string[] => h.integrity.filter((l) => l.endsWith(` ${id}`)).map((l) => l.split(' ')[0])
  /** The process's exit, reported: by itself (P1, P7.1), or after its kill. */
  const exited = async (): Promise<void> => { await run.exit(); if (run.exits) await until(() => run.exits!() > 0) }
  switch (ending) {
    case 'P1': {
      await exited()
      expectLedger(kind.name, ending, 'exited', before, snap(id, keys), at(['gone', 'end']))
      expect(integrity(), 'the session\'s end ends its count').toContain('endSession')
      viaCall('the session\'s end ends its integrity count')
      break
    }
    case 'P2': {
      ipcKill(id)
      expectLedger(kind.name, ending, 'killed', before, snap(id, keys), at(['kill'], true))
      // The account lease is moved off the session at the kill, and released when the process has ended (a call, on the test's own lease).
      if (run.leaseReleases) { expect(run.leaseReleases(), `${kind.name}: the lease while its process winds down`).toBe(0); viaCall('the lease is held while its process winds down') }
      await exited()
      if (run.leaseReleases) { expect(run.leaseReleases(), `${kind.name}: the lease once its process ended`).toBe(1); rowsMet.add('the lease goes when its process does'); viaCall('the lease goes when its process does') }
      expectLedger(kind.name, ending, 'exited', before, snap(id, keys), at(['kill', 'gone', 'end'], true))
      expect(integrity()).toContain('endSession')
      viaCall('a close\'s session end ends its integrity count')
      expect(h.tabCalls, 'a close forgets the tab and ends the session kept for it').toEqual([`forgetRemoteHelperTab ${id}`, `keptTabClosed ${id}`])
      viaCall('a close forgets the tab and ends its kept session (T1)')
      break
    }
    case 'P3.1': {
      ipcKill(id, 'restart')
      const next = await launching(() => kind.start(id))
      const both: Keys = { runs: [...keys.runs], leases: keys.leases, conversations: keys.conversations, cannot: keys.cannot }
      const nowKeys: Keys = { ...next.keys, leases: [...keys.leases, ...next.keys.leases] }
      const respawned = snap(id, nowKeys)
      expect(respawned.restartKills, 'the next spawn takes the Restart\'s mark').toBe(false)
      const oldOnly = snap(id, both)
      await exited()
      const stale = snap(id, nowKeys)
      // The stale exit releases nothing of the session: what the respawn holds, it still holds.
      for (const f of FACTS) if (CLASS[f] !== 'gone') expect(stale[f], `${kind.name} P3.1 stale: ${f}`).toBe(respawned[f])
      // ...but the old process's own records go with it.
      const oldAfter = snap(id, both)
      for (const f of ['windowClosersOnExit', 'endingRuns'] as Fact[]) if (oldOnly[f]) { expect(oldAfter[f], `${kind.name} P3.1: the old process's ${f}`).toBe(false); checked.byState.add(f) }
      expect(integrity()).not.toContain('endSession')
      viaCall('a stale exit ends no integrity count')
      expect(h.sent.filter(([ch]) => ch === `pty:exit:${id}`), 'a stale exit tells the tab nothing').toEqual([])
      viaCall('a stale exit tells the tab nothing')
      checked.cells++
      break
    }
    case 'P3.2': {
      ipcKill(id, 'restart')
      const killed = snap(id, keys)
      expectLedger(kind.name, ending, 'killed', before, killed, at(['kill']))
      expect(killed.restartKills, 'a Restart\'s kill marks the session').toBe(true)
      await exited()
      expectLedger(kind.name, ending, 'exited', before, snap(id, keys), at(['kill', 'gone', 'end']))
      expect(snap(id, keys).restartKills, 'the exit takes the Restart\'s mark').toBe(false)
      checked.byState.add('restartKills')
      expect(integrity(), 'the exit after a Restart restarts the count quietly').not.toContain('endSession')
      expect(integrity()).toContain('resetSession')
      viaCall('the exit after a Restart restarts the integrity count quietly')
      break
    }
    case 'P3.3': {
      ipcKill(id, 'restart')
      const options = kind.options()
      const prep = beginSpawnPreparation(win, id, options.shellOnly ? null : ((options.provider ?? DEFAULT_PROVIDER_ID) as never))
      await exited()
      const parked = snap(id, keys)
      expect(parked.refreshWaitSpawns, 'the start is pending').toBe(true)
      // The session's end is parked on the pending start: its 'end' facts survive.
      expectLedger(kind.name, ending, 'parked', before, parked, at(['kill', 'gone']))
      expect(integrity()).not.toContain('endSession')
      viaCall('a parked end ends no integrity count')
      kind.fresh?.(id)
      await launching(async () => { prep.spawn(kind.options() as never); await started(id) })
      const landed = snap(id, keys)
      expect(landed.refreshWaitSpawns, `${kind.name} P3.3: the start landed`).toBe(false)
      expect(landed.ptySessions).toBe(true)
      // The landing takes the parked end with it: the session goes on, nothing of its end is run.
      for (const f of FACTS) if (CLASS[f] === 'end' && before[f]) expect(landed[f], `${kind.name} P3.3 landed: ${f} (end) must survive the landing`).toBe(true)
      expect(integrity(), `${kind.name} P3.3: the landing ends no session`).not.toContain('endSession')
      viaCall('a landing ends no session')
      checked.byState.add('refreshWaitSpawns')
      break
    }
    case 'P7.1': {
      const quit = gracefulExitAllPty(5_000)
      await exited()
      await quit
      expectLedger(kind.name, ending, 'exited', before, snap(id, keys), at(['gone', 'end']))
      expect(h.tabCalls, 'a quit never closes a tab').toEqual([])
      viaCall('a quit or a sweep never closes a tab (T1)')
      break
    }
    case 'P7.2':
    case 'P7.3': {
      if (ending === 'P7.2') {
        const quit = gracefulExitAllPty(100)
        await tick(100)
        await quit
      } else {
        killAllPty()
      }
      const killed = snap(id, keys)
      expectLedger(kind.name, ending, 'killed', before, killed, at(['kill']))
      // A sweep leaves an SSH tab's setup mark and its targets (a Restart or a quit keeps them for a close or an End to come).
      if (before.sshSetupTargetBySession && !before.sshTmuxWrappedBySession && !before.endDispatchedBySession) {
        expect([killed.sshSetupTargetBySession, killed.sshTargetBySession], `${kind.name} ${ending}: the SSH targets under a setup mark`).toEqual([true, true])
        rowsMet.add('P7 keeps the SSH targets under a setup mark')
      }
      // The grace with no exit (the stand-in's timers; a helper tab's exit comes from its holder).
      if (fake) {
        await tick(GRACE)
        // H2's premise (flipped by S2.6): the process table says the killed process is gone, its exit never reported.
        expect(keys.runs.every((r) => processGone((r as { pid: number }).pid)), `${kind.name} ${ending}: at the grace the killed process is gone by the process table`).toBe(true)
        expectLedger(kind.name, ending, 'graced', before, snap(id, keys), at(['kill', 'grace']))
      }
      await exited()
      expectLedger(kind.name, ending, 'exited', before, snap(id, keys), at(['kill', 'grace', 'gone', 'end']))
      expect(h.tabCalls, 'a sweep never closes a tab').toEqual([])
      viaCall('a quit or a sweep never closes a tab (T1)')
      break
    }
  }
  if (kind.family === 'helper-here') {
    // The fake manager: told of a close by P2 only, and its kept sessions never asked for.
    const asked = helperAsked.slice(askedFrom)
    expect(asked.filter((k) => k === 'tabClosed').length, `${kind.name} ${ending}: the helper told of a close`).toBe(ending === 'P2' ? 1 : 0)
    viaCall('the session helper is told of a close by P2 only')
    // (keepsLaunchOf is the read every launch's teardown asks, answered no here; a respawn's own launch asks to take one over.)
    expect(asked.filter((k) => /kept|keep/i.test(k) && k !== 'keepsLaunchOf' && !k.startsWith('launch:')), `${kind.name} ${ending}: the helper's kept sessions`).toEqual([])
    viaCall('the session helper\'s kept sessions are never asked')
  }
}

beforeAll(() => {
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'teardown-ledger-')))
  project = path.join(h.root, 'project')
  for (const d of [project, path.join(h.root, 'profiles', PROFILE), path.join(h.root, 'bin')]) fs.mkdirSync(d, { recursive: true })
  registerPtyHandlers(() => win)
  killHandler = handlers.get('pty:kill')!
  registerStandIns()
})
afterAll(() => {
  setSessionHelper(null)
  _resetProviderRegistryForTest()
  // TEST CLEANUP GUARD: only this test's own folder under the temp folder.
  if (path.basename(h.root).startsWith('teardown-ledger-') && path.dirname(h.root) === fs.realpathSync.native(os.tmpdir())) {
    fs.rmSync(h.root, { recursive: true, force: true })
  }
})

/** After each cell: every session ended, every process's exit reported. */
function endAll(): void {
  killAllPty()
  for (const r of h.runs) r.exit(0)
  h.runs.length = 0
  vi.clearAllTimers()
  vi.useRealTimers()
  h.osPlatform = null
  h.logging = false
  h.settings = {}
  expect(h.otherChildren).toEqual([])
}
function cells(kinds: Kind[], first: number): void {
  kinds.forEach((kind, k) => {
    for (const ending of ENDINGS) {
      it(`${kind.name}, ${ending}`, async () => {
        vi.useFakeTimers()
        if (kind.family === 'ssh') h.osPlatform = 'linux'
        await drive(kind, first + k, ending)
      })
    }
  })
}

describe('the teardown ledger: this computer, through node-pty', () => {
  afterEach(endAll)
  cells(localKinds('node-pty'), 0)
})

describe('the teardown ledger: this computer, through the session helper (a fake manager)', () => {
  beforeAll(() => { setSessionHelper(fakeManager as never) })
  afterAll(() => { setSessionHelper(null) })
  afterEach(endAll)
  cells(localKinds('helper-here'), 3)
})

describe('the teardown ledger: legacy SSH', () => {
  afterEach(endAll)
  cells(sshKinds(), 6)
})

/** A tab through the session helper on another machine: the real remote launch over a fake ssh, held by a fake holder. */
const SHA = 'a'.repeat(64)
const MACHINE = {
  did: '0123456789abcdef0123456789abcdef', host: 'linux-box.example', port: 22, user: 'ops', label: 'Linux box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/ops', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/local/bin/claude',
  path: '/usr/local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
  [SECOND]: { path: '/home/ops/.local/bin/agent', version: '0.157.1' },
}
const SSH_TAB = { host: 'linux-box.example', port: 22, username: 'ops', remotePath: '~', detachable: false }
let holder: InstanceType<typeof FakeHolder> | null = null
let store = ''
function plugInRemote(): void {
  const ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: process.platform,
    settings: () => ({ remoteSessionsThroughHelper: true }),
    machines: { findByTarget: () => MACHINE, installId: () => 'f'.repeat(32) } as never,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: () => {},
    signals: { toolsServed: () => true, status: () => {}, event: () => {}, serve: () => false, ended: () => {} },
  })
  ssh.host = {
    answer: (c) => {
      if (c.script === 'hold') return { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ ...holder!.record(), endpoint: `/tmp/aicc-1000/${holder!.sid}-0123456789abcdef.sock` })}\n` }
      if (c.script === 'reads' || c.script === 'files') return { stdout: result(c.values[0], {}) }
      return { code: 1 }
    },
    bridge: () => holder!.connect(),
  }
}
function remoteKinds(): Kind[] {
  const kind = (name: string, extra: Record<string, unknown>): Kind => ({
    name, family: 'helper-remote',
    // Its own records are the session helper's (part 2's neighbours); here, its entry, its marks and a typed line.
    holds: ['ptySessions', 'recentWrites', 'livePtySessions', 'sessionMeta'],
    options: () => ({ ssh: SSH_TAB, cols: 100, rows: 30, ...extra }),
    fresh(id) { holder = new FakeHolder(remoteSessionId(id), id, store) },
    async start(id) {
      this.fresh!(id)
      const held = holder!
      // Its end, once asked (a kill), is carried out only when the test reports the exit.
      let open!: () => void
      held.endGate = new Promise<void>((r) => { open = r })
      spawnPty(win, id, this.options() as never)
      await until(() => held.attached !== null && held.launch !== null)
      writePty(id, 'hello\r')
      // The tab's process is the key of its process-keyed facts; its exit is counted on the process itself.
      const proc = sessionRunForTest(id)
      expect(proc, `${this.name}: the tab's process is registered`).toBeDefined()
      let exits = 0
      proc!.onExit(() => { exits++ })
      return {
        keys: { runs: [proc], leases: [], conversations: [], cannot: { takenLeases: NOT_HERE, uncertainConversations: NOT_HERE } },
        exit: () => { open(); if (held.endsAsked === 0) held.exitChild(0) },
        exits: () => exits,
      }
    },
  })
  return [kind('remote Claude Code', {}), kind('remote second provider', { provider: SECOND, [named('{w}Options')]: { model: 'stand-in-model', permissionsPreset: 'standard' } }), kind('remote terminal', { shellOnly: true })]
}

describe('the teardown ledger: through the session helper on another machine', () => {
  beforeAll(() => { store = fs.mkdtempSync(path.join(h.root, 'holder-')); plugInRemote() })
  afterAll(() => { setRemoteHelperDeps(null) })
  afterEach(async () => {
    killAllPty()
    await new Promise((r) => setTimeout(r, 50))
    h.runs.length = 0
    h.logging = false
    h.settings = {}
    expect(h.otherChildren).toEqual([])
  })
  remoteKinds().forEach((kind, k) => {
    for (const ending of ENDINGS) it(`${kind.name}, ${ending}`, async () => { await drive(kind, 9 + k, ending) }, 20_000)
  })
})

describe('the second provider\'s carry: a Switch account waits for the old run to end', () => {
  afterEach(endAll)
  const second = localKinds('node-pty')[2]
  const runEnded = (id: string, ms: number): Promise<boolean> => pmExport<(sid: string, t: number) => Promise<boolean>>('{w}RunEnded')(id, ms)
  /** Asked with a short wait, the fake clock moved past it. */
  const ask = async (id: string): Promise<boolean> => { const p = runEnded(id, 10); await vi.advanceTimersByTimeAsync(10); return p }

  it('not ended while the old run is ending; ended once its exit is reported; the kept conversation survives the kill', async () => {
    vi.useFakeTimers()
    const id = sid(20, 'C1')
    const run = await second.start(id)
    ipcKill(id, 'restart')
    expect(await ask(id), 'the old run is still ending').toBe(false)
    rowsMet.add('carry: not ended while the old run ends')
    viaCall('carry: not ended while the old run ends')
    expect(snap(id, run.keys).keptConversations, 'the conversation the next run resumes').toBe(true)
    rowsMet.add('carry: the kept conversation survives the kill')
    await run.exit()
    expect(await ask(id), 'its exit was reported').toBe(true)
    rowsMet.add('carry: ended after its exit')
    viaCall('carry: ended after its exit')
  })

  it('a killed run whose exit never comes counts as ended on the next call after the grace', async () => {
    vi.useFakeTimers()
    const id = sid(20, 'C2')
    await second.start(id)
    ipcKill(id, 'restart')
    expect(await ask(id)).toBe(false)
    await vi.advanceTimersByTimeAsync(GRACE)
    expect(await ask(id), 'the grace passed with no exit').toBe(true)
    rowsMet.add('carry: ended after the grace')
    viaCall('carry: ended after the grace')
  })
})

describe('the order of a teardown: the first release of each named call, as on the base', () => {
  afterEach(endAll)
  const second = localKinds('node-pty')[2]
  /** The releases a teardown makes, by the name each is recorded under (pty:exit: the window is told). */
  const RELEASES = new Set(['gatewayUnregister', 'kill', 'profileHoldReleased', 'unbindLaunchProvider', 'resetSession', 'unbindLaunchTelemetry', 'unbindLaunchRegistrations', 'stopWatchdog',
    'endSession', 'clearSessionMeta', 'markPtySessionGone', 'unbindLaunchFiles', 'removeLocalSessionSettings', 'removeLocalSessionMcpConfig', 'removeLocalSessionStatusUrl',
    'clearClaudeAccount', 'stopWatchingAccountIdentity', 'teardownVisionSession', 'pty:exit'])
  const firsts = (from: number): string[] => {
    const out: string[] = []
    for (const n of h.journal.slice(from)) if (RELEASES.has(n) && !out.includes(n)) out.push(n)
    return out
  }
  const precedes = (order: string[], a: string, b: string): void => {
    expect(order.includes(a) && order.includes(b), `${a} and ${b} are both released`).toBe(true)
    expect(order.indexOf(a), `${a} before ${b}`).toBeLessThan(order.indexOf(b))
  }
  /** Recorded from the base (4862cdfa9). A change to either list needs the reviewer's sign-off (plan S2.1.1). */
  const CLOSE_ORDER = [
    'gatewayUnregister', 'kill', 'unbindLaunchProvider', 'resetSession', 'unbindLaunchTelemetry', 'unbindLaunchRegistrations', 'stopWatchdog',
    'clearSessionMeta', 'markPtySessionGone', 'endSession', 'unbindLaunchFiles', 'removeLocalSessionSettings', 'removeLocalSessionMcpConfig', 'removeLocalSessionStatusUrl',
    'clearClaudeAccount', 'stopWatchingAccountIdentity', 'teardownVisionSession', 'pty:exit',
  ]
  const EXIT_ORDER = [
    'clearSessionMeta', 'markPtySessionGone', 'endSession', 'unbindLaunchFiles', 'gatewayUnregister', 'removeLocalSessionSettings', 'removeLocalSessionMcpConfig', 'removeLocalSessionStatusUrl',
    'unbindLaunchProvider', 'resetSession', 'unbindLaunchTelemetry', 'unbindLaunchRegistrations', 'stopWatchdog',
    'clearClaudeAccount', 'stopWatchingAccountIdentity', 'teardownVisionSession', 'pty:exit',
  ]

  it('a close of the second provider\'s tab, then its exit', async () => {
    vi.useFakeTimers()
    const id = sid(21, 'O1')
    const run = await second.start(id)
    const from = h.journal.length
    ipcKill(id)
    await run.exit()
    const order = firsts(from)
    expect(order).toEqual(CLOSE_ORDER)
    viaCall('order: a close')
    // The three hard pairs.
    precedes(order, 'unbindLaunchRegistrations', 'stopWatchdog')
    precedes(order, 'kill', 'unbindLaunchProvider')
    precedes(order, 'gatewayUnregister', 'kill')
    viaCall('order: the three hard pairs')
  })

  it('a natural exit of the second provider\'s tab', async () => {
    vi.useFakeTimers()
    const id = sid(21, 'O2')
    const run = await second.start(id)
    const from = h.journal.length
    await run.exit()
    const order = firsts(from)
    expect(order).toEqual(EXIT_ORDER)
    viaCall('order: a natural exit')
    precedes(order, 'unbindLaunchRegistrations', 'stopWatchdog')
    expect(order, 'nothing is killed').not.toContain('kill')
  })
})

/** The names of a source text's top-level \`const|let|var x = new Map|Set|WeakMap|WeakSet(...)\`, from its syntax tree: a type annotation that holds an '=', a \`new\` on the next line, a cast or an \`export\` are all counted. */
function moduleStores(text: string): string[] {
  type Node = { type: string; [k: string]: unknown }
  const unwrap = (e: Node): Node => (['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'ParenthesizedExpression', 'TSTypeAssertion'].includes(e.type) ? unwrap(e.expression as Node) : e)
  const out: string[] = []
  for (const top of parse(text, { sourceType: 'module', plugins: ['typescript'] }).program.body as unknown as Node[]) {
    const decl = top.type === 'ExportNamedDeclaration' ? (top.declaration as Node | null) : top
    if (decl?.type !== 'VariableDeclaration') continue
    for (const d of decl.declarations as Array<{ id: Node; init: Node | null }>) {
      const init = d.init && unwrap(d.init)
      const callee = init?.type === 'NewExpression' ? (init.callee as Node) : null
      if (callee?.type === 'Identifier' && ['Map', 'Set', 'WeakMap', 'WeakSet'].includes(callee.name as string) && d.id.type === 'Identifier') out.push(d.id.name as string)
    }
  }
  return out
}

describe('the ratchet: pty-manager.ts\'s module-level maps and sets may only fall', () => {
  // 38 on the base (4862cdfa9), as the plan counted before S1: S1 moved no store.
  // 35 since beta.34 S2.2: ptySessions, refreshWaitSpawns and restartKills are the
  // session directory's record (src/main/sessions/session-directory.ts).
  // 32 since beta.34 S2.4: launchPendingSessions, pendingWrites and recentWrites are
  // the input of the record's run (session-directory.ts RunInput).
  // 29 since S2.5.2: the agent runs' folders, the window closers on exit and the ending
  // runs are fields of the processes' end records and of the tab's record
  // (session-directory.ts ProcessEnd).
  // 16 since S2.7.1: the second provider's ten run facts are its run part's (session-directory.ts Run.provider), its
  // gateway token mark its package's, and its kept conversation and context rollout the tab's slot (Slots.tab).
  // 11 since S2.7.2: the Claude Code transcript and folder are its run part's, the resume target a respawn kept its tab
  // slot's, and the indexed run and the not-indexed mark two facts of the tab's record (session-directory.ts Slots).
  // 10 since S2.7.4: the shell-only profile hold is its run's (session-directory.ts Run.profileHold).
  // Left: the eight SSH stores, the uncertain conversations and the taken leases.
  const RATCHET = 10
  const source = fs.readFileSync(path.join(process.cwd(), 'src', 'main', 'pty-manager.ts'), 'utf8')
  const stores = moduleStores(source)

  it('the counter sees the shapes a line pattern misses, and not what is not a module-level store', () => {
    const sample = [
      'const plain = new Map<string, number>()',
      'export const typed: Map<string, () => void> = new Map()',
      'let split = new Set<string>(',
      ')',
      'const next = new',
      '  WeakMap<object, string>()',
      'const cast = new WeakSet<object>() as WeakSet<object>',
      'function inner() { const nested = new Map() }',
      'const notAStore = [1].map(() => new Map())',
      'const other = new Date()',
    ].join('\n')
    expect(moduleStores(sample)).toEqual(['plain', 'typed', 'split', 'next', 'cast'])
  })

  it(`at most ${RATCHET}, and every one is a fact of the ledger (a store moved out lowers the number here, in the same change)`, () => {
    expect(stores.length).toBeLessThanOrEqual(RATCHET)
    // S2.7 review round 1: a fact a provider's package keeps (its gateway token mark, plan Q3) is no store of pty-manager.ts.
    const read = new Set(Object.values(SESSION_STORE_NAMES).filter((n) => !n.startsWith('session-registry ') && !n.startsWith('session-directory ') && !n.startsWith('provider package ')))
    expect([...stores].sort()).toEqual([...read].sort())
  })
})

describe('the reader', () => {
  it('answers null for a keyed fact asked with no key: a missing list and an empty one alike', () => {
    const keyed = ['takenLeases', 'windowClosersOnExit', 'uncertainConversations'] as const
    for (const keys of [undefined, {}, { runs: [], leases: [], conversations: [] }]) {
      const answer = sessionStoresForTest('ledger-absent', keys as never)
      for (const f of keyed) expect(answer[f], `${f} over ${JSON.stringify(keys)}`).toBeNull()
    }
    // With a key it answers for real: nothing is held for a process, a lease or a conversation no session made.
    const asked = sessionStoresForTest('ledger-absent', { runs: [{} as never], leases: [{} as never], conversations: ['none'] })
    for (const f of keyed) expect(asked[f], `${f} over a key`).toBe(false)
  })

  it('is kept away from every provider: lifecycleCore carries none of its stores, nor the password-bearing SSH targets', () => {
    const core = lifecycleCore() as unknown as Record<string, unknown>
    for (const name of ['ledgerStores', 'sshTargetBySession', 'sshSetupTargetBySession']) expect(name in core, `lifecycleCore carries ${name}`).toBe(false)
  })
})

describe('the acquisition guard', () => {
  it('every fact was held at some point of some ending, or is listed with why it cannot be', () => {
    for (const f of FACTS) {
      if (NOT_HELD[f]) expect(seenHeld.has(f), `${f} is listed as never held, and was`).toBe(false)
      else expect(seenHeld.has(f), `${f} was never held: the ledger would pass it vacuously`).toBe(true)
    }
    expect(HOLES.every((x) => /^H\d+$/.test(x.id) && x.why.length > 0), 'every exception row carries its id').toBe(true)
    // No stale row: each was met (the fact held, and still held where the row says).
    for (const x of HOLES) expect(holesSeen.has(x), `hole row ${x.id} ${x.fact} was never met`).toBe(true)
    for (const r of ROWS) expect(rowsMet.has(r), `row "${r}" was never met`).toBe(true)
    // Every fact is read as state. Released and proved so: byState. Kept by its class (bounded or weak, never let go at
    // an ending): proved by state to survive. Never held: NOT_HELD. Besides the facts, the file asserts rows by a call:
    // the neighbours' (the integrity count, the session helper, T1's two, the lease, the carry, the order). Two release
    // lines of the facts above are proved by a call only (CALL_ONLY), each by a row that must have been met.
    const kept = FACTS.filter((f) => CLASS[f] === 'bounded' && seenHeld.has(f))
    for (const x of CALL_ONLY) expect(byCall.has(x.via), `${x.fact}: the call row "${x.via}" was never met`).toBe(true)
    process.stderr.write(`[teardown-ledger] cells ${checked.cells}; facts released and proved by state ${checked.byState.size} of ${FACTS.length}; kept and proved by state ${kept.length}; never held ${Object.keys(NOT_HELD).length}; `
      + `rows proved by a call ${byCall.size}; release lines proved only by a call ${CALL_ONLY.length} (${CALL_ONLY.map((x) => x.fact).join(', ')}); keyed-fact declarations ${checked.declared.size}\n`)
    expect(checked.byState.size + kept.length + Object.keys(NOT_HELD).length, 'every fact is accounted for').toBe(FACTS.length)
  })
})
