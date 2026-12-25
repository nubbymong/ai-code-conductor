// The session input module (src/main/session-input/, 2.1.3-beta.9 section
// A1; ADR-030 row 3's submit): the one door through which main types into a
// session on its own initiative. Moving the app's own typing behind it changes
// nothing that is typed, in what order or when; this pins what each door types,
// through the REAL spawnPty and the real writePty (the rest of main mocked, as
// codex-ask-carrier.test.ts does), so the same assertions held on beta, against
// the pty-manager functions the door took over, before anything moved.
// submitRetry (2.1.3-beta.10 section A2) is the one change: a Codex retry now
// goes through the Codex composer rule, so its Codex and SSH Persistent cases
// are new (red on the base, bee1e075, which had no submitRetry); its other
// Claude Code cases are the earlier submitLine assertions, re-pointed.
//
//  - submitRetry (the Watchdog's retry; 2.1.3-beta.10 section A2): a Claude
//    Code session's answers nothing: since PR 763 fix round 9 the line, then
//    Enter as its own write PROMPT_ENTER_DELAY_MS after the line's last slice
//    (until then the line and Enter in one write, what submitLine wrote),
//    into a local session and into one the session helper holds (its writes
//    become the helper's raw input frames); the same text again within
//    300 ms is dropped, and a line over 256 bytes is chunked, as writePty
//    does for every write, its Enter after the last slice; an SSH Persistent
//    session's (over fake ports: a fresh copy of the module, the session
//    wrapped in tmux) is the leave key and the line, then the leave key and
//    Enter. These retry cases are red on 38e0edcb, which wrote one write.
//    (submitLine, which these
//    cases were first written against, is gone since 2.1.3-beta.18 section 4:
//    the Claude Code package's retry member types the same bytes.) A Codex session's goes to
//    the run screen's submit with a 5 s ready wait and answers its result,
//    never written raw; the wait's end is fixed at the call (readyBy) and the
//    Watchdog's incident check is handed on with it (PR #746 review; red on
//    8bbd33ad, which passed neither); with no run screen registered it is the
//    session gone, and nothing is typed.
//  - submitMarker (an Agent Canvas marker): a Codex session's goes to the
//    run screen's submit with the marker queue's bound and answers its result;
//    a Claude Code session's is held by queueClaudeMarkerLine for the run it
//    was handed for, and never for a later one; no run answers session-gone.
//  - askQuestion and handOffAskQuestion (Ask Conductor on Codex): only a Codex
//    session launched as Ask takes a question, through the run screen's submit,
//    never as the raw question and Enter; the characters Codex's prompt drops
//    are removed first and the dock told; the log names a question by its
//    length only.
//  - handOffAskQuestion on Claude Code (2.1.3-beta.43): a live Ask tab takes
//    one as a prompt button's Send does: the text, then Enter as its own
//    write, only while its prompt is up with nothing typed there.
//  - pasteEnvelope (a channel message, beta.9 section A2): each session's envelopes go
//    out whole and in order, each through the 256-byte, 12 ms chunked writer
//    with no duplicate guard; with one in flight and 16 waiting the next drops
//    the oldest waiting and counts it; a terminal replaced mid-envelope gets
//    none of the rest, nor does the new one; with no terminal nothing is kept.
//  - sendExitKeys (the quit keys, beta.9 section A2), directly and through
//    gracefulExitPty: since beta.15 section B3 the keys
//    the session's provider names, at their times. A Claude Code session's:
//    Escape at once, Ctrl-C at 100 ms, /exit and Enter at
//    300 ms, also through the session helper's terminal. A Codex session's:
//    Escape at once, Ctrl-C at 30 ms, Ctrl-C again at 1,500 ms, and no /exit
//    (these times are this file's stand-in provider's; the package's own are
//    held in pty-quit-exit-keys-local.test.ts, red there on 3d447f1d and on
//    1251d798); a session with no
//    agent gets none (both new in B3: red on 4252cbfc, which typed Escape,
//    Ctrl-C and /exit into every session it was handed). Nothing more once the
//    terminal ended or was replaced, and nothing into a terminal that is not
//    the session's. A key whose write fails (a process that died before its
//    exit was told) is dropped, never thrown out of its timer or the quit; the
//    next key is still tried at its time, and the quit ends at its timeout.
//    The pasteEnvelope tests and the other gracefulExitPty ones were run first
//    on beta, against pastePty and gracefulExitPty, and all held but one:
//    there a terminal replaced during the quit still got Ctrl-C and /exit
//    (beta asked only whether the session had a terminal). The two failed-write
//    tests came in review and were red on the code before that fix.
//  - the ports: the PTY manager registers them once, when it loads; a second
//    registration throws and changes nothing, and before any registration
//    each door that types through a port throws instead of dropping the input.
//
// Mutants this must catch: a Codex retry written raw with Enter; a Claude Code
// retry routed to the Codex rule; the leave key dropped from an SSH Persistent
// session's retry; a marker typed into a run started after its own;
// an Ask question written raw with Enter; a second registration taking over
// the doors; a door that types nothing, silently, before the registration;
// an envelope deduped; the paste queue's bound changed; an envelope's tail
// written after its terminal was replaced; a quit key's failed write thrown;
// the quit keys typed from one fixed list, not the session's provider's.
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

type PtyRecord = { writes: string[]; proc?: unknown }
type Queued = { sessionId: string; line: string; runLive: () => boolean; canvasId?: string; waiting?: () => void }
const h = vi.hoisted(() => {
  /** A stand-in for the session helper's terminal (session-helper/helper-pty.ts):
   *  what it is handed to write becomes a raw input frame to the holder
   *  (HelperPty.write, attached: conn.sendInput(bytes)). */
  class FakeHelperPty {
    readonly throughHelper = true
    readonly frames: Buffer[] = []
    pid = 7301
    cols = 100
    rows = 30
    process = 'claude'
    handleFlowControl = false
    onData() { return { dispose() {} } }
    onExit() { return { dispose() {} } }
    write(data: string) { this.frames.push(Buffer.from(data, 'utf8')) }
    resize() {}
    kill() {}
    pause() {}
    resume() {}
    clear() {}
  }
  return {
    FakeHelperPty,
    ptys: [] as PtyRecord[],
    /** Sessions whose agent terminal the session helper holds. */
    held: new Map<string, InstanceType<typeof FakeHelperPty>>(),
    infos: [] as string[],
    notices: [] as Array<Record<string, unknown>>,
    submits: [] as Array<{ sessionId: string; text: string; readyWaitMs: number }>,
    /** Each submit's options in full (PR #746 review: readyBy, stillWanted). */
    submitOpts: [] as Array<Record<string, unknown>>,
    submitAnswer: { delivered: true } as Record<string, unknown>,
    queued: [] as Queued[],
    withRunScreen: true,
    resources: '',
  }
})

vi.mock('node-pty', () => ({
  spawn: () => {
    const rec: PtyRecord = { writes: [] }
    h.ptys.push(rec)
    rec.proc = {
      pid: 7300, process: 'pwsh', cols: 100, rows: 30,
      onData: () => ({ dispose: () => {} }),
      onExit: () => ({ dispose: () => {} }),
      write: (d: string) => { rec.writes.push(String(d)) },
      resize: () => {}, kill: () => {}, pause: () => {}, resume: () => {}, clear: () => {},
    }
    return rec.proc
  },
}))
vi.mock('../../../src/main/session-helper/manager', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/session-helper/manager')>()
  return {
    ...real,
    spawnAgentPty: (ctx: { sessionId: string }, ...rest: Parameters<typeof real.spawnAgentPty> extends [unknown, ...infer R] ? R : never) => {
      const held = h.held.get(ctx.sessionId)
      return held ?? real.spawnAgentPty(ctx as Parameters<typeof real.spawnAgentPty>[0], ...rest)
    },
  }
})
vi.mock('../../../src/main/ipc/setup-handlers', () => {
  const nodeFs = require('node:fs') as typeof import('node:fs')
  const nodeOs = require('node:os') as typeof import('node:os')
  const nodePath = require('node:path') as typeof import('node:path')
  const dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'ccc-session-input-res-'))
  h.resources = dir
  return { getResourcesDirectory: () => dir, getDataDirectory: () => dir, registerSetupHandlers: () => {}, writeCliSetupPty: () => {} }
})
vi.mock('electron', () => ({
  app: { getPath: () => '/mock/userData', getAppPath: () => process.cwd(), getVersion: () => '0.0.0-test', on: () => {}, quit: () => {} },
  ipcMain: { handle: () => {}, on: () => {} },
  BrowserWindow: class {},
  nativeTheme: { shouldUseDarkColors: false },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: (m: string) => { h.infos.push(m) }, logWarn: (m: string) => { h.infos.push(m) }, logError: () => {} }))
vi.mock('../../../src/main/logging/logging-service', () => ({ getLogSupervisor: () => null, getTranscriptBinder: () => null }))
vi.mock('../../../src/main/conductor-mcp-server', () => ({ getConductorMcpPort: () => 0, registerCodexReviewSession: () => {}, registerClaudeReviewSession: () => {}, unregisterCodexReviewSession: () => {}, releaseMcpSessionProvider: () => {} }))
vi.mock('../../../src/main/providers', async () => (await import('../../helpers/provider-package-parts')).withProviderPackageParts(await (() => ({
  providerCapability: () => ({ enabled: true }),
  getProvider: (id: string) => (id === 'codex' ? codexProvider() : claudeProvider()),
}))()))
await (await import('../../helpers/provider-package-parts')).loadProviderPackageParts()
vi.mock('../../../src/main/canvas/codex-canvas-launch', () => ({ prepareCodexCanvasLaunch: () => ({ designatedWorktree: null, guidance: null }) }))
vi.mock('../../../src/main/canvas/claude-marker-typing', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/canvas/claude-marker-typing')>()),
  queueClaudeMarkerLine: (sessionId: string, line: string, runLive: () => boolean, canvasId?: string, _enter?: unknown, _reader?: unknown, waiting?: () => void) => { h.queued.push({ sessionId, line, runLive, canvasId, waiting }) },
}))
vi.mock('../../../src/main/providers/claude/spawn', () => ({ resolveClaudeBinary: () => ({ cmd: 'claude', source: 'system' }), resolveHostColorScheme: () => 'dark' }))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/canvas/canvas-plugin', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../src/main/canvas/canvas-plugin')>()), ensureCanvasPlugin: () => null }))
vi.mock('../../../src/main/hooks', () => ({ getGateway: () => null, isExactBindSourceActive: () => true }))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => {} }))
vi.mock('../../../src/main/hooks/per-session-settings', () => ({
  writeLocalSessionSettings: () => null, removeLocalSessionSettings: () => {}, writeLocalSessionMcpConfig: () => null, removeLocalSessionMcpConfig: () => {}, removeLocalSessionStatusUrl: () => {},
}))
vi.mock('../../../src/main/claude-account-identity', () => ({
  captureClaudeAccount: () => {}, clearClaudeAccount: () => {}, getAccountIdentity: () => null, pushAccountIdentity: () => {}, startWatchingAccountIdentity: () => {}, stopWatchingAccountIdentity: () => {}, getWatchedProfileId: () => null,
}))
vi.mock('../../../src/main/session-registry', () => ({ updateSessionMeta: () => {}, clearSessionMeta: () => {}, markPtySessionAlive: () => {}, markPtySessionGone: () => {}, isPtySessionLive: () => true }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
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
  setupProfileLinks: () => {}, syncPrimaryCredentialsWithGlobal: () => {}, backupProfileHomeToCanonical: () => {},
}))

/** The registered Claude Code provider: a launch with nothing to run, and
 *  the quit keys as the Claude Code package names them (the package's own
 *  are held to these in pty-quit-exit-keys-local.test.ts). Since 2.1.3-beta.18
 *  section 4 the doors type a Claude Code session through its package's run
 *  screen, so this is the package's own (providers/claude/run-screen.ts). */
function claudeProvider(): Record<string, unknown> {
  return {
    resolveBinary: () => ({ cmd: 'claude', source: 'system' }),
    buildSpawnCommand: () => ({ cmd: 'pwsh', args: [], env: {} }),
    ingestSessionTelemetry: () => ({ stop: () => {} }),
    exitKeys: [{ data: '\x1b', atMs: 0 }, { data: '\x03', atMs: 100 }, { data: '/exit\r', atMs: 300 }],
    runScreen: doors.claude,
  }
}
/** The registered Codex provider, with the run screen's submit recorded, and
 *  the quit keys as the Codex package names them (held to the package's own
 *  in pty-quit-exit-keys-local.test.ts). Since 2.1.3-beta.18 section 4 the
 *  doors reach the submit through the Codex package's door members, built
 *  here over this fake (providers/codex/run-screen-doors.ts). */
function codexProvider(): Record<string, unknown> {
  const base = {
    has: () => true,
    submit: async (sessionId: string, text: string, opts: { readyWaitMs: number }) => { h.submits.push({ sessionId, text, readyWaitMs: opts.readyWaitMs }); h.submitOpts.push({ ...opts }); return h.submitAnswer },
  }
  return {
    resolveBinary: () => ({ cmd: 'claude', source: 'system' }),
    buildSpawnCommand: () => ({ cmd: '/proven/codex', args: [], env: {}, logLine: '--sandbox workspace-write' }),
    ingestSessionTelemetry: () => ({ stop: () => {} }),
    exitKeys: [{ data: '\x1b', atMs: 0 }, { data: '\x03', atMs: 30 }, { data: '\x03', atMs: 1_500 }],
    ...(h.withRunScreen ? {
      runScreen: {
        open: () => {}, feed: () => {}, resize: () => {}, close: () => {},
        ...base,
        ...doors.codexDoorMembers!(base as never),
      },
    } : {}),
  }
}
/** The two packages' door members, loaded below (getProvider is asked only once the tests run). */
const doors: { claude?: unknown; codexDoorMembers?: typeof import('../../../src/main/providers/codex/run-screen-doors').codexDoorMembers } = {}
doors.claude = (await import('../../../src/main/providers/claude/run-screen')).CLAUDE_RUN_SCREEN
doors.codexDoorMembers = (await import('../../../src/main/providers/codex/run-screen-doors')).codexDoorMembers

const { spawnPty, killPty, gracefulExitPty, isSessionWritable } = await import('../../../src/main/pty-manager')
const { submitRetry, submitPrompt, PROMPT_ENTER_DELAY_MS, RETRY_CODEX_READY_WAIT_MS, submitMarker, askQuestion, handOffAskQuestion, cancelAskQuestion, ASK_READY_WAIT_MS, ASK_WAITING_SAID_MS, setSessionInputPorts, pasteEnvelope, sendExitKeys } = await import('../../../src/main/session-input')
type Run = Parameters<typeof sendExitKeys>[1]
const { MARKER_FALLBACK_FLUSH_MS } = await import('../../../src/main/canvas/canvas-marker-queue')
const { IPC } = await import('../../../src/shared/ipc-channels')
type SpawnOpts = NonNullable<Parameters<typeof spawnPty>[2]>

const fakeWin = {
  isDestroyed: () => false,
  webContents: { send: (channel: string, payload: unknown) => { if (channel === IPC.ASK_CONDUCTOR_NOTICE) h.notices.push(payload as Record<string, unknown>) } },
} as unknown as Parameters<typeof spawnPty>[0]
const HOME = path.resolve(os.tmpdir(), 'ccc-session-input-home')
const codexLaunch = () => ({ lease: { release: vi.fn() }, executable: '/proven/codex', env: { CODEX_HOME: HOME }, sessionsDir: path.join(HOME, 'sessions'), home: HOME }) as unknown as SpawnOpts['codexLaunch']
const EMOJI = String.fromCodePoint(0x1f680)
const { markAskLaunch, _resetAskLaunchesForTest } = await import('../../../src/main/ask-conductor/ask-sessions')
const { setClaudeMarkerSender, resolveClaudeMarkerAnswer } = await import('../../../src/main/canvas/claude-marker-typing')
const { claudeWhyTag } = await import('../../../src/shared/claude-screen')
const MARKER = 'Approved v2 on the canvas'
const CANVAS = 'c1c2c3c4c5c6c7c8c9c0d1d2'

let seq = 0
let SID = ''
const sids: string[] = []
const nextSid = (): string => { SID = `sinp${String(++seq).padStart(20, '0')}`; sids.push(SID); return SID }
const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** A local Claude Code session, its launch line already typed (it is held for
 *  300 ms after the spawn). Its terminal's writes from here on. */
async function claudeSession(sessionId = nextSid()): Promise<PtyRecord> {
  const before = h.ptys.length
  try { spawnPty(fakeWin, sessionId, { cwd: os.tmpdir(), cols: 100, rows: 30 }) } catch { /* registered before any later throw */ }
  await tick(400)
  const rec = h.ptys[before] ?? { writes: [] }
  rec.writes.length = 0
  return rec
}
/** A local Codex session (Ask Conductor's when `isAsk`). Its terminal's writes. */
async function codexSession(extra: Partial<SpawnOpts> = {}, sessionId = nextSid()): Promise<PtyRecord> {
  const before = h.ptys.length
  spawnPty(fakeWin, sessionId, { cwd: os.tmpdir(), cols: 100, rows: 30, provider: 'codex', codexOptions: { permissionsPreset: 'standard' }, codexLaunch: codexLaunch(), ...extra })
  await tick(5)
  const rec = h.ptys[before]
  rec.writes.length = 0
  return rec
}
const allWrites = (): string => h.ptys.map((p) => p.writes.join('')).join('')

beforeEach(() => {
  h.infos = []
  h.notices = []
  h.submits = []
  h.submitOpts = []
  h.submitAnswer = { delivered: true }
  h.queued = []
  h.withRunScreen = true
  h.held.clear()
  vi.useRealTimers()
})

afterEach(() => {
  vi.useRealTimers()
  for (const id of sids.splice(0)) { try { killPty(id) } catch { /* best effort */ } }
})

afterAll(() => {
  if (h.resources) { try { fs.rmSync(h.resources, { recursive: true, force: true }) } catch { /* best effort */ } }
})

describe('submitRetry: the Watchdog\'s retry into a Claude Code session is the line, then Enter as its own write', () => {
  it('a local session: exactly the line, then Enter PROMPT_ENTER_DELAY_MS later, once each, and no answer', async () => {
    const term = await claudeSession()
    vi.useFakeTimers()
    expect(submitRetry(SID, 'continue')).toBeUndefined()
    expect(term.writes).toEqual(['continue'])
    await vi.advanceTimersByTimeAsync(PROMPT_ENTER_DELAY_MS - 1)
    expect(term.writes).toEqual(['continue'])
    await vi.advanceTimersByTimeAsync(1)
    expect(term.writes).toEqual(['continue', '\r'])
    await vi.advanceTimersByTimeAsync(2_000)
    expect(term.writes).toEqual(['continue', '\r'])
    expect(h.submits).toEqual([])
  })

  it('a session the helper holds: the line, then Enter, as two raw input frames, and nothing outside the helper', async () => {
    const id = nextSid()
    const helper = new h.FakeHelperPty()
    h.held.set(id, helper)
    const ptysBefore = h.ptys.length
    await claudeSession(id)
    helper.frames.length = 0
    vi.useFakeTimers()
    submitRetry(id, 'continue')
    await vi.advanceTimersByTimeAsync(PROMPT_ENTER_DELAY_MS)
    expect(helper.frames.map((f) => f.toString('utf8'))).toEqual(['continue', '\r'])
    expect(h.ptys.length).toBe(ptysBefore)
    expect(h.submits).toEqual([])
  })

  it('the same text again within 300 ms is dropped; after it, the line goes again', async () => {
    const term = await claudeSession()
    vi.useFakeTimers()
    submitRetry(SID, 'continue')
    await vi.advanceTimersByTimeAsync(299)
    submitRetry(SID, 'continue')
    await vi.advanceTimersByTimeAsync(1)
    expect(term.writes).toEqual(['continue', '\r'])
    await vi.advanceTimersByTimeAsync(1)
    submitRetry(SID, 'continue')
    await vi.advanceTimersByTimeAsync(PROMPT_ENTER_DELAY_MS)
    expect(term.writes).toEqual(['continue', '\r', 'continue', '\r'])
  })

  it('a line over 256 bytes goes in 256-byte slices, 12 ms apart, whole and in order, its Enter after the last slice', async () => {
    const term = await claudeSession()
    vi.useFakeTimers()
    const line = 'x'.repeat(600)
    submitRetry(SID, line)
    expect(term.writes).toEqual(['x'.repeat(256)])
    await vi.advanceTimersByTimeAsync(12)
    expect(term.writes).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(12)
    expect(term.writes).toEqual(['x'.repeat(256), 'x'.repeat(256), 'x'.repeat(88)])
    await vi.advanceTimersByTimeAsync(PROMPT_ENTER_DELAY_MS - 1)
    expect(term.writes).toHaveLength(3)
    await vi.advanceTimersByTimeAsync(1)
    expect(term.writes).toEqual(['x'.repeat(256), 'x'.repeat(256), 'x'.repeat(88), '\r'])
    expect(term.writes.join('')).toBe(`${line}\r`)
  })

  it('an SSH Persistent session (wrapped in tmux): the leave key and the line, then the leave key and Enter', async () => {
    // A fresh copy of the module over fake ports: this file's sessions are
    // local, and none of them is wrapped.
    vi.resetModules()
    const fresh = await import('../../../src/main/session-input')
    const { TMUX_WHEEL_EXIT_KEY } = await import('../../../src/shared/tmux-wheel')
    const writes: Array<[string, string]> = []
    const run = {} as never
    fresh.setSessionInputPorts({
      write: (sessionId, data) => { writes.push([sessionId, data]) },
      run: () => run, tmuxWrapped: () => true, providerOf: () => 'claude', isAskSession: () => false,
    })
    vi.useFakeTimers()
    expect(fresh.submitRetry('sshp', 'continue')).toBeUndefined()
    expect(writes).toEqual([['sshp', `${TMUX_WHEEL_EXIT_KEY}continue`]])
    await vi.advanceTimersByTimeAsync(fresh.PROMPT_ENTER_DELAY_MS)
    expect(writes).toEqual([['sshp', `${TMUX_WHEEL_EXIT_KEY}continue`], ['sshp', `${TMUX_WHEEL_EXIT_KEY}\r`]])
    expect(h.submits).toEqual([])
  })
})

describe('submitRetry: the Watchdog\'s retry into a Codex session, by the Codex composer rule', () => {
  it('through the run screen\'s submit with a 5 s ready wait, answering its result; nothing typed raw', async () => {
    const term = await codexSession()
    h.submitAnswer = { delivered: false, reason: 'busy-timeout' }
    const before = allWrites()
    const answer = submitRetry(SID, 'continue')
    expect(answer).toBeInstanceOf(Promise)
    expect(await answer).toEqual({ delivered: false, reason: 'busy-timeout' })
    expect(RETRY_CODEX_READY_WAIT_MS).toBe(5_000)
    expect(h.submits).toEqual([{ sessionId: SID, text: 'continue', readyWaitMs: 5_000 }])
    expect(term.writes).toEqual([])
    expect(allWrites()).toBe(before)
  })

  it('its 5 s counts from the call (readyBy), and the Watchdog\'s incident check goes with it (PR #746 review)', async () => {
    await codexSession()
    const stillWanted = (): boolean => true
    const from = Date.now()
    await submitRetry(SID, 'continue', stillWanted)
    const to = Date.now()
    const opts = h.submitOpts[0]
    expect(opts.readyWaitMs).toBe(RETRY_CODEX_READY_WAIT_MS)
    // Fixed as the Watchdog asks, not when the run's queue reaches it.
    expect(opts.readyBy).toBeGreaterThanOrEqual(from + RETRY_CODEX_READY_WAIT_MS)
    expect(opts.readyBy).toBeLessThanOrEqual(to + RETRY_CODEX_READY_WAIT_MS)
    expect(opts.stillWanted).toBe(stillWanted)
  })

  it('with no run screen registered: session gone, nothing typed', async () => {
    const term = await codexSession()
    h.withRunScreen = false
    expect(await submitRetry(SID, 'continue')).toEqual({ delivered: false, reason: 'session-gone' })
    expect(term.writes).toEqual([])
    expect(h.submits).toEqual([])
  })
})

describe('submitMarker: an Agent Canvas marker', () => {
  it('a Codex session: through the run screen\'s submit, within the marker queue\'s bound, answering its result; nothing typed raw', async () => {
    const term = await codexSession()
    h.submitAnswer = { delivered: false, reason: 'busy-timeout' }
    const answer = submitMarker(SID, MARKER, CANVAS)
    expect(answer).toBeInstanceOf(Promise)
    expect(await answer).toEqual({ delivered: false, reason: 'busy-timeout' })
    expect(h.submits).toEqual([{ sessionId: SID, text: MARKER, readyWaitMs: MARKER_FALLBACK_FLUSH_MS }])
    expect(term.writes).toEqual([])
    expect(h.queued).toEqual([])
  })

  // #880: a note the door must hold for a turn says so, one way for both assistants.
  it('hands the waiting notice to the marker door of either assistant', async () => {
    const waiting = (): void => {}
    await codexSession()
    await submitMarker(SID, MARKER, CANVAS, waiting)
    expect(h.submitOpts.at(-1)).toMatchObject({ whileWorking: 'after', onWaiting: waiting })
    await claudeSession()
    submitMarker(SID, MARKER, CANVAS, waiting)
    expect(h.queued.at(-1)!.waiting).toBe(waiting)
  })

  it('a Codex session with no run screen registered: session gone, nothing typed', async () => {
    const term = await codexSession()
    h.withRunScreen = false
    expect(await submitMarker(SID, MARKER)).toEqual({ delivered: false, reason: 'session-gone' })
    expect(term.writes).toEqual([])
  })

  it('a Claude Code session: held by queueClaudeMarkerLine with its canvas, for the run it was handed for only', async () => {
    const first = await claudeSession()
    expect(submitMarker(SID, MARKER, CANVAS)).toBeUndefined()
    expect(h.queued.map(({ sessionId, line, canvasId }) => ({ sessionId, line, canvasId }))).toEqual([{ sessionId: SID, line: MARKER, canvasId: CANVAS }])
    expect(first.writes).toEqual([])
    const { runLive } = h.queued[0]
    expect(runLive()).toBe(true)
    // A restart is a new run of the same session: the held marker is not its.
    await claudeSession(SID)
    expect(runLive()).toBe(false)
    // The new run's own marker is bound to it.
    submitMarker(SID, MARKER)
    expect(h.queued[1].runLive()).toBe(true)
    killPty(SID)
    expect(h.queued[1].runLive()).toBe(false)
  })

  it('a session with no run: session gone, nothing held or typed', async () => {
    await claudeSession()
    killPty(SID)
    expect(await submitMarker(SID, MARKER)).toEqual({ delivered: false, reason: 'session-gone' })
    expect(await submitMarker('none0000none0000none0000', MARKER)).toEqual({ delivered: false, reason: 'session-gone' })
    expect(h.queued).toEqual([])
    expect(h.infos).toContain(`[canvas-marker] ${SID}: no running session, so a marker was not typed`)
  })
})

describe('Ask Conductor on Codex: askQuestion and handOffAskQuestion', () => {
  it('a Codex session not launched as Ask takes no question, and nothing is typed', async () => {
    const term = await codexSession()
    expect(await handOffAskQuestion(fakeWin, SID, 'type this')).toEqual({ delivered: false, reason: 'session-gone' })
    expect(h.submits).toEqual([])
    expect(term.writes).toEqual([])
    expect(h.notices).toEqual([])
  })

  it('a Claude Code session, or none, takes no question either', async () => {
    const term = await claudeSession()
    expect(await handOffAskQuestion(fakeWin, SID, 'type this')).toEqual({ delivered: false, reason: 'session-gone' })
    expect(await handOffAskQuestion(fakeWin, 'none0000none0000none0000', 'type this')).toEqual({ delivered: false, reason: 'session-gone' })
    expect(h.submits).toEqual([])
    expect(term.writes).toEqual([])
  })

  it('a Codex Ask session: the dropped characters removed with the notice, then through the run screen\'s submit, never raw with Enter', async () => {
    const term = await codexSession({ isAsk: true })
    expect(await handOffAskQuestion(fakeWin, SID, `and then? ${EMOJI}${EMOJI}`)).toEqual({ delivered: true })
    expect(h.notices).toEqual([{ sessionId: SID, kind: 'removed', count: 2, question: `and then? ${EMOJI}${EMOJI}` }])
    expect(h.submits).toEqual([{ sessionId: SID, text: 'and then? ', readyWaitMs: ASK_READY_WAIT_MS }])
    expect(term.writes).toEqual([])
    expect(allWrites()).not.toContain('and then?')
  })

  it('a question not delivered is told to the dock, with why', async () => {
    await codexSession({ isAsk: true })
    h.submitAnswer = { delivered: false, reason: 'prompt-on-screen' }
    expect(await handOffAskQuestion(fakeWin, SID, 'what now')).toEqual({ delivered: false, reason: 'prompt-on-screen' })
    expect(h.notices).toEqual([{ sessionId: SID, kind: 'not-delivered', reason: 'prompt-on-screen', question: 'what now' }])
  })

  it('a question that may already be at the session is told to the dock as such', async () => {
    await codexSession({ isAsk: true })
    h.submitAnswer = { delivered: false, reason: 'prompt-on-screen', typed: true }
    await handOffAskQuestion(fakeWin, SID, 'what now')
    expect(h.notices).toEqual([{ sessionId: SID, kind: 'not-delivered', reason: 'prompt-on-screen', typed: true, question: 'what now' }])
  })

  it('the log names a question by its length only', async () => {
    await codexSession({ isAsk: true })
    const q = 'my project is called ORCHIDWORD'
    await handOffAskQuestion(fakeWin, SID, q)
    expect(h.infos.join('\n')).not.toContain('ORCHIDWORD')
    expect(h.infos).toContain(`[codex-ask] ${SID}: a question of ${q.length} characters typed into Codex's prompt`)
  })

  it('the launch\'s own question, not on argv, goes the same way once the run is registered', async () => {
    const id = nextSid()
    const before = h.ptys.length
    spawnPty(fakeWin, id, { cwd: os.tmpdir(), cols: 100, rows: 30, provider: 'codex', codexOptions: { permissionsPreset: 'standard' }, codexLaunch: codexLaunch(), isAsk: true, askPrompt: 'how do I add an account?' })
    expect(h.submits).toEqual([])
    await tick(20)
    expect(h.submits).toEqual([{ sessionId: id, text: 'how do I add an account?', readyWaitMs: ASK_READY_WAIT_MS }])
    expect(h.ptys[before].writes.join('')).not.toContain('account')
  })

  it('askQuestion: with no run screen for the session, session gone, told to the dock, never a rejection', async () => {
    const term = await codexSession({ isAsk: true })
    h.withRunScreen = false
    expect(await askQuestion(fakeWin, SID, 'hello')).toEqual({ delivered: false, reason: 'session-gone' })
    expect(h.notices).toEqual([{ sessionId: SID, kind: 'not-delivered', reason: 'session-gone', question: 'hello' }])
    expect(term.writes).toEqual([])
  })

  // 2.1.3-beta.44: a question that takes a while says so, can be taken back, and says when it went.
  it('a question that takes a while is told to the dock as waiting, with Cancel, then as sent; a quick one says neither', async () => {
    await codexSession({ isAsk: true })
    let answer: (v: unknown) => void = () => {}
    h.submitAnswer = new Promise((resolve) => { answer = resolve }) as never
    vi.useFakeTimers()
    const asked = handOffAskQuestion(fakeWin, SID, 'what now')
    await vi.advanceTimersByTimeAsync(ASK_WAITING_SAID_MS - 1)
    expect(h.notices).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect(h.notices).toEqual([{ sessionId: SID, kind: 'waiting', question: 'what now', cancel: true }])
    answer({ delivered: true })
    expect(await asked).toEqual({ delivered: true })
    expect(h.notices.at(-1)).toEqual({ sessionId: SID, kind: 'sent', question: 'what now' })
    h.notices = []
    h.submitAnswer = { delivered: true }
    await handOffAskQuestion(fakeWin, SID, 'quick')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(h.notices).toEqual([])
  })

  /** A submit held until answered, as one that waits for Codex's composer is. */
  function held(): (v: Record<string, unknown>) => void {
    let answer: (v: Record<string, unknown>) => void = () => {}
    h.submitAnswer = new Promise((resolve) => { answer = resolve }) as never
    return (v) => answer(v)
  }
  const stillWanted = (): boolean => (h.submitOpts.at(-1) as { stillWanted: () => boolean }).stillWanted()

  it.each([
    ['the live tab\'s question', (q: string) => handOffAskQuestion(fakeWin, SID, q)],
    ['the launch\'s opening question', (q: string) => askQuestion(fakeWin, SID, q)],
  ])('%s taken back while it waits: the run screen is told, and nothing more is said of it', async (_name, ask) => {
    await codexSession({ isAsk: true })
    const answer = held()
    const asked = ask('what now')
    await Promise.resolve()
    expect(stillWanted()).toBe(true)
    expect(cancelAskQuestion(SID, 'what now')).toBe(true)
    expect(stillWanted()).toBe(false)
    answer({ delivered: false, reason: 'session-gone' })
    expect(await asked).toEqual({ delivered: false, reason: 'session-gone' })
    expect(h.notices).toEqual([])
    expect(cancelAskQuestion(SID, 'what now')).toBe(false)
  })

  it('one taken back after it may be at the prompt still says so', async () => {
    await codexSession({ isAsk: true })
    const answer = held()
    const asked = handOffAskQuestion(fakeWin, SID, 'what now')
    await Promise.resolve()
    cancelAskQuestion(SID, 'what now')
    answer({ delivered: false, reason: 'not-drawn', typed: true })
    await asked
    expect(h.notices).toEqual([{ sessionId: SID, kind: 'not-delivered', reason: 'not-drawn', typed: true, question: 'what now' }])
  })

  it('the same question asked again while it waits joins it: one submit, and both take its answer', async () => {
    await codexSession({ isAsk: true })
    const answer = held()
    const one = askQuestion(fakeWin, SID, 'what now')
    const two = handOffAskQuestion(fakeWin, SID, 'what now')
    await Promise.resolve()
    expect(h.submits).toHaveLength(1)
    answer({ delivered: true })
    expect([await one, await two]).toEqual([{ delivered: true }, { delivered: true }])
    h.submitAnswer = { delivered: true }
    expect(await handOffAskQuestion(fakeWin, SID, 'what now')).toEqual({ delivered: true })
    expect(h.submits).toHaveLength(2)
  })
})

describe('Ask Conductor on Claude Code: handOffAskQuestion types a live tab\'s question as a prompt button\'s Send does', () => {
  // 2.1.3-beta.43: the window used to write the question and its Enter in one
  // write, which Claude Code takes as text once the two are 64 characters or
  // more, so a longer question stayed typed and unsent.
  /** What the tab's view answers when main reads its prompt. */
  let reading: { ok: boolean; reason?: string; images?: number; draft?: true } = { ok: true, images: 0 }
  /** What the view answers for a screen whose prompt is not up, by the rule that held it (claudeWhyTag). */
  const notUp = (why: 'blocking-words' | 'no-prompt-box' | 'no-rows'): { ok: false; reason: string } => ({ ok: false, reason: `not at the prompt ${claudeWhyTag(why, { rows: 40, footerRows: 0 })}` })
  let reads = 0
  beforeEach(() => {
    reading = { ok: true, images: 0 }
    reads = 0
    setClaudeMarkerSender((ask) => {
      if (ask.mode !== 'read') return true
      reads++
      resolveClaudeMarkerAnswer({ requestId: ask.requestId, ...reading })
      return true
    })
  })
  afterEach(() => _resetAskLaunchesForTest())

  /** A live Claude Code tab, marked as Ask Conductor's as pty:spawn marks its launch. */
  async function claudeAskSession(): Promise<PtyRecord> {
    const term = await claudeSession()
    markAskLaunch(SID, null)
    return term
  }

  it('a question of 200 characters goes as its text, then its Enter as a write of its own', async () => {
    const term = await claudeAskSession()
    const question = 'how do I add an account? '.repeat(8)
    expect(question).toHaveLength(200)
    vi.useFakeTimers()
    const answer = handOffAskQuestion(fakeWin, SID, question)
    await vi.advanceTimersByTimeAsync(0)
    expect(term.writes).toEqual([question])
    await vi.advanceTimersByTimeAsync(PROMPT_ENTER_DELAY_MS)
    expect(term.writes).toEqual([question, '\r'])
    expect(await answer).toEqual({ delivered: true })
    expect(h.submits).toEqual([])
    expect(h.notices).toEqual([])
    expect(h.infos.join('\n')).not.toContain('add an account')
  })

  it.each([
    ['a question on the screen', notUp('blocking-words')],
    ['text at the prompt that was not sent', { ok: true, images: 0, draft: true as const }],
  ])('%s: refused at once, nothing is typed, and the answer says the prompt was not free', async (_what, answer) => {
    const term = await claudeAskSession()
    reading = answer
    expect(await handOffAskQuestion(fakeWin, SID, 'what now')).toEqual({ delivered: false, reason: 'prompt-on-screen' })
    expect(reads).toBe(1)
    expect(term.writes).toEqual([])
  })

  // A Cancel accepted means nothing was typed, so from the moment the text is written there is nothing to take back.
  it('a Cancel after the text was written is refused, and the question asked again joins it: the text is there once', async () => {
    const term = await claudeAskSession()
    vi.useFakeTimers()
    const first = handOffAskQuestion(fakeWin, SID, 'what now')
    await vi.advanceTimersByTimeAsync(0)
    expect(term.writes).toEqual(['what now'])
    expect(cancelAskQuestion(SID, 'what now')).toBe(false)
    const again = handOffAskQuestion(fakeWin, SID, 'what now')
    await vi.advanceTimersByTimeAsync(PROMPT_ENTER_DELAY_MS)
    expect([await first, await again]).toEqual([{ delivered: true }, { delivered: true }])
    await vi.advanceTimersByTimeAsync(10_000)
    expect(term.writes).toEqual(['what now', '\r'])
  })

  // 2.1.3-beta.43: while Claude Code is still starting there is no prompt box yet, so the same question is pressed again.
  it('a question asked while Claude Code is still starting is sent once its prompt is up, and typed once', async () => {
    const term = await claudeAskSession()
    reading = notUp('no-prompt-box')
    vi.useFakeTimers()
    const answer = handOffAskQuestion(fakeWin, SID, 'what now')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(reads).toBe(2)
    expect(term.writes).toEqual([])
    reading = { ok: true, images: 0 }
    await vi.advanceTimersByTimeAsync(1_000 + PROMPT_ENTER_DELAY_MS)
    expect(await answer).toEqual({ delivered: true })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(term.writes).toEqual(['what now', '\r'])
  })

  it('a prompt that never comes: the last refusal after 20 seconds, nothing typed', async () => {
    const term = await claudeAskSession()
    reading = notUp('no-prompt-box')
    vi.useFakeTimers()
    let answered: unknown
    void handOffAskQuestion(fakeWin, SID, 'what now').then((a) => { answered = a })
    await vi.advanceTimersByTimeAsync(19_999)
    expect(answered).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(answered).toEqual({ delivered: false, reason: 'prompt-on-screen' })
    expect(reads).toBe(21)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(reads).toBe(21)
    expect(term.writes).toEqual([])
  })

  it('the same question asked again while the first waits for the prompt is typed once', async () => {
    const term = await claudeAskSession()
    reading = notUp('no-prompt-box')
    vi.useFakeTimers()
    const first = handOffAskQuestion(fakeWin, SID, 'what now')
    await vi.advanceTimersByTimeAsync(500)
    const second = handOffAskQuestion(fakeWin, SID, 'what now')
    reading = { ok: true, images: 0 }
    await vi.advanceTimersByTimeAsync(5_000)
    expect(term.writes).toEqual(['what now', '\r'])
    expect(await first).toEqual({ delivered: true })
    expect(await second).toEqual({ delivered: true })
  })

  it.each([
    ['ends', (): void => { killPty(SID) }],
    ['is no longer Ask Conductor\'s', (): void => { _resetAskLaunchesForTest() }],
  ])('a tab that %s while its question waits: the session gone, nothing typed', async (_what, happen) => {
    const term = await claudeAskSession()
    reading = notUp('no-prompt-box')
    vi.useFakeTimers()
    const answer = handOffAskQuestion(fakeWin, SID, 'what now')
    await vi.advanceTimersByTimeAsync(500)
    happen()
    reading = { ok: true, images: 0 }
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await answer).toEqual({ delivered: false, reason: 'session-gone' })
    expect(term.writes).toEqual([])
  })

  it('a tab started again while its question waits: nothing typed into the new process', async () => {
    await claudeAskSession()
    reading = notUp('no-prompt-box')
    const answer = handOffAskQuestion(fakeWin, SID, 'what now')
    await tick(50)
    killPty(SID)
    const next = await claudeSession(SID)
    markAskLaunch(SID, null)
    reading = { ok: true, images: 0 }
    expect(await answer).toEqual({ delivered: false, reason: 'session-gone' })
    expect(next.writes).toEqual([])
  })

  it('a question refused and asked again at once is typed once, not answered as sent while nothing went', async () => {
    const term = await claudeAskSession()
    reading = { ok: false, reason: `not at the prompt ${claudeWhyTag('blocking-words', { rows: 40, footerRows: 0 })}` }
    expect(await handOffAskQuestion(fakeWin, SID, 'what now')).toEqual({ delivered: false, reason: 'prompt-on-screen' })
    reading = { ok: true, images: 0 }
    vi.useFakeTimers()
    const again = handOffAskQuestion(fakeWin, SID, 'what now')
    await vi.advanceTimersByTimeAsync(PROMPT_ENTER_DELAY_MS)
    expect(await again).toEqual({ delivered: true })
    expect(term.writes).toEqual(['what now', '\r'])
  })

  // 2.1.3-beta.44: what a question that waits for its prompt says, and how it is taken back.
  it('a question that waits for its prompt tells the dock once, with Cancel, and one that goes at once says nothing', async () => {
    const term = await claudeAskSession()
    vi.useFakeTimers()
    const now = handOffAskQuestion(fakeWin, SID, 'one')
    await vi.advanceTimersByTimeAsync(PROMPT_ENTER_DELAY_MS)
    expect(await now).toEqual({ delivered: true })
    expect(h.notices).toEqual([])
    reading = notUp('no-prompt-box')
    const waits = handOffAskQuestion(fakeWin, SID, 'two')
    await vi.advanceTimersByTimeAsync(3_000)
    expect(h.notices).toEqual([{ sessionId: SID, kind: 'waiting', question: 'two', cancel: true }])
    reading = { ok: true, images: 0 }
    await vi.advanceTimersByTimeAsync(2_000)
    expect(await waits).toEqual({ delivered: true })
    expect(h.notices).toHaveLength(1)
    expect(term.writes).toEqual(['one', '\r', 'two', '\r'])
  })

  it('a question taken back while it waits is never typed, also when the prompt comes up at once', async () => {
    const term = await claudeAskSession()
    reading = notUp('no-prompt-box')
    vi.useFakeTimers()
    const answer = handOffAskQuestion(fakeWin, SID, 'what now')
    await vi.advanceTimersByTimeAsync(1_500)
    expect(cancelAskQuestion(SID, 'what now')).toBe(true)
    reading = { ok: true, images: 0 }
    await vi.advanceTimersByTimeAsync(30_000)
    expect(await answer).toEqual({ delivered: false, reason: 'session-gone' })
    expect(term.writes).toEqual([])
    expect(cancelAskQuestion(SID, 'what now')).toBe(false)
    expect(cancelAskQuestion(SID, 'never asked')).toBe(false)
  })

  it('a question taken back while its prompt is being read is not typed', async () => {
    const term = await claudeAskSession()
    let late: (() => void) | null = null
    setClaudeMarkerSender((ask) => {
      if (ask.mode !== 'read') return true
      late = () => resolveClaudeMarkerAnswer({ requestId: ask.requestId, ok: true, images: 0 })
      return true
    })
    const answer = handOffAskQuestion(fakeWin, SID, 'what now')
    await tick(20)
    expect(cancelAskQuestion(SID, 'what now')).toBe(true)
    late!()
    expect(await answer).toEqual({ delivered: false, reason: 'session-gone' })
    expect(term.writes).toEqual([])
  })

  it('asked again after it was taken back, it is pressed anew and typed once', async () => {
    const term = await claudeAskSession()
    reading = notUp('no-prompt-box')
    vi.useFakeTimers()
    const first = handOffAskQuestion(fakeWin, SID, 'what now')
    await vi.advanceTimersByTimeAsync(500)
    cancelAskQuestion(SID, 'what now')
    const again = handOffAskQuestion(fakeWin, SID, 'what now')
    reading = { ok: true, images: 0 }
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await first).toEqual({ delivered: false, reason: 'session-gone' })
    expect(await again).toEqual({ delivered: true })
    expect(term.writes).toEqual(['what now', '\r'])
  })

  it('the same question asked again on the tab\'s new run is pressed there, not joined to the old wait', async () => {
    await claudeAskSession()
    reading = notUp('no-prompt-box')
    const first = handOffAskQuestion(fakeWin, SID, 'what now')
    await tick(50)
    killPty(SID)
    const next = await claudeSession(SID)
    markAskLaunch(SID, null)
    reading = { ok: true, images: 0 }
    expect(await handOffAskQuestion(fakeWin, SID, 'what now')).toEqual({ delivered: true })
    expect(next.writes).toEqual(['what now', '\r'])
    expect(await first).toEqual({ delivered: false, reason: 'session-gone' })
  })

  it('a question dropped as the double of a button\'s press of the same words takes that press\'s answer', async () => {
    const term = await claudeAskSession()
    reading = notUp('blocking-words')
    const button = submitPrompt(SID, 'what now', 'send')
    const answer = handOffAskQuestion(fakeWin, SID, 'what now')
    expect(await button).toMatchObject({ outcome: 'not-sent', reason: 'prompt-on-screen' })
    expect(await answer).toEqual({ delivered: false, reason: 'prompt-on-screen' })
    expect(term.writes).toEqual([])
  })

  it('a screen that cannot be read yet is pressed again too', async () => {
    const term = await claudeAskSession()
    reading = notUp('no-rows')
    vi.useFakeTimers()
    const answer = handOffAskQuestion(fakeWin, SID, 'what now')
    await vi.advanceTimersByTimeAsync(1_000)
    reading = { ok: true, images: 0 }
    await vi.advanceTimersByTimeAsync(1_000 + PROMPT_ENTER_DELAY_MS)
    expect(await answer).toEqual({ delivered: true })
    expect(term.writes).toEqual(['what now', '\r'])
  })

  it('a tab with no run: the session gone', async () => {
    await claudeAskSession()
    killPty(SID)
    expect(await handOffAskQuestion(fakeWin, SID, 'what now')).toEqual({ delivered: false, reason: 'session-gone' })
  })
})

/** A channel envelope as formatTier1 shapes one: bracketed paste around it. */
const envelope = (words: string): string => `\x1b[200~[ccc-channel:manual ts=2026-11-19T00:00:00Z]\n\n${words}\n\n[/ccc-channel]\x1b[201~`

describe('pasteEnvelope: a channel message, as a Tier 1 paste', () => {
  it('each session\'s envelopes go out whole, one after another, in the order handed in; two sessions do not mix', async () => {
    const a = await claudeSession()
    const A = SID
    const b = await claudeSession()
    const B = SID
    vi.useFakeTimers()
    const a1 = envelope(`first ${'a'.repeat(600)}`)
    const a2 = envelope(`second ${'a'.repeat(300)}`)
    const b1 = envelope(`first ${'b'.repeat(400)}`)
    const b2 = envelope('second')
    expect([pasteEnvelope(A, a1), pasteEnvelope(B, b1), pasteEnvelope(A, a2), pasteEnvelope(B, b2)]).toEqual([0, 0, 0, 0])
    await vi.advanceTimersByTimeAsync(500)
    const slices = (s: string): string[] => s.match(/[\s\S]{1,256}/g) ?? []
    expect(a.writes).toEqual([...slices(a1), ...slices(a2)])
    expect(b.writes).toEqual([...slices(b1), ...slices(b2)])
  })

  it('each through the chunked writer: 256-byte slices, 12 ms apart', async () => {
    const term = await claudeSession()
    vi.useFakeTimers()
    const env = `${'x'.repeat(600)}\r`
    pasteEnvelope(SID, env)
    expect(term.writes).toEqual(['x'.repeat(256)])
    await vi.advanceTimersByTimeAsync(11)
    expect(term.writes).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(term.writes).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(12)
    expect(term.writes).toEqual(['x'.repeat(256), 'x'.repeat(256), `${'x'.repeat(88)}\r`])
  })

  it('with no duplicate guard: the same envelope twice goes in twice, a submitted one included', async () => {
    const term = await claudeSession()
    vi.useFakeTimers()
    const same = envelope('the same words')
    const submitted = '[ccc-channel:manual] the same words\r'
    pasteEnvelope(SID, same)
    pasteEnvelope(SID, same)
    pasteEnvelope(SID, submitted)
    pasteEnvelope(SID, submitted)
    await vi.advanceTimersByTimeAsync(50)
    expect(term.writes).toEqual([same, same, submitted, submitted])
  })

  it('with one envelope in flight and 16 waiting, the next drops the oldest waiting and counts it; the rest go in order', async () => {
    const term = await claudeSession()
    vi.useFakeTimers()
    const env = (n: number): string => envelope(`${String(n).padStart(2, '0')} ${'e'.repeat(300)}`)
    const counts: number[] = []
    for (let n = 1; n <= 17; n++) counts.push(pasteEnvelope(SID, env(n)))
    expect(counts).toEqual(new Array(17).fill(0))
    expect(pasteEnvelope(SID, env(18))).toBe(1)
    await vi.advanceTimersByTimeAsync(2000)
    const kept = [1, ...Array.from({ length: 16 }, (_, i) => i + 3)]
    expect(term.writes.join('')).toBe(kept.map(env).join(''))
  })

  it('a terminal replaced mid-envelope gets none of the rest, nor does the new one, and what waited is dropped', async () => {
    const first = await claudeSession()
    vi.useFakeTimers()
    pasteEnvelope(SID, `${'Q'.repeat(1000)}\r`)
    pasteEnvelope(SID, envelope('waiting'))
    expect(first.writes).toEqual(['Q'.repeat(256)])
    const before = h.ptys.length
    // A restart: a new run of the same session.
    try { spawnPty(fakeWin, SID, { cwd: os.tmpdir(), cols: 100, rows: 30 }) } catch { /* registered before any later throw */ }
    expect(h.ptys.length).toBe(before + 1)
    // The new run is the session's terminal now: a spawn that threw before
    // registering it would leave none, and beta's presence-only check would pass.
    expect(isSessionWritable(SID)).toBe(true)
    await vi.advanceTimersByTimeAsync(1000)
    expect(first.writes).toEqual(['Q'.repeat(256)])
    const second = h.ptys[before].writes.join('')
    // Not 'QQ': the new run's launch line names its cwd, the random temp folder
    // (ccc-vitest-<tag>-<six random characters>), and two Qs side by side in
    // those six come up now and then (CI run 48615447841). A leftover chunk of
    // the envelope is 256 Qs, or 232 and the Enter; the folder's name cannot
    // hold eight in a row.
    expect(second).not.toContain('Q'.repeat(8))
    expect(second).not.toContain('waiting')
  })

  it('a session with no terminal: nothing is typed, and nothing is kept for later', async () => {
    const term = await claudeSession()
    killPty(SID)
    vi.useFakeTimers()
    const writesBefore = allWrites()
    expect(pasteEnvelope(SID, envelope('nobody home'))).toBe(0)
    await vi.advanceTimersByTimeAsync(50)
    expect(allWrites()).toBe(writesBefore)
    vi.useRealTimers()
    await claudeSession(SID)
    expect(allWrites()).not.toContain('nobody home')
    expect(term.writes).toEqual([])
  })
})

const EXIT_KEYS = ['\x1b', '\x03', '/exit\r']

describe('the quit keys into a CLI the app started', () => {
  it('through gracefulExitPty: Escape at once, Ctrl-C at 100 ms, then /exit and Enter at 300 ms, and nothing after', async () => {
    const term = await claudeSession()
    vi.useFakeTimers()
    void gracefulExitPty(SID, 5000)
    expect(term.writes).toEqual(['\x1b'])
    vi.advanceTimersByTime(99)
    expect(term.writes).toEqual(['\x1b'])
    vi.advanceTimersByTime(1)
    expect(term.writes).toEqual(['\x1b', '\x03'])
    vi.advanceTimersByTime(199)
    expect(term.writes).toEqual(['\x1b', '\x03'])
    vi.advanceTimersByTime(1)
    expect(term.writes).toEqual(EXIT_KEYS)
    vi.advanceTimersByTime(1000)
    expect(term.writes).toEqual(EXIT_KEYS)
  })

  it('through gracefulExitPty: a session the helper holds gets the same keys as raw input frames, in order', async () => {
    const id = nextSid()
    const helper = new h.FakeHelperPty()
    h.held.set(id, helper)
    await claudeSession(id)
    helper.frames.length = 0
    vi.useFakeTimers()
    void gracefulExitPty(id, 5000)
    vi.advanceTimersByTime(300)
    expect(helper.frames.map((f) => f.toString('utf8'))).toEqual(EXIT_KEYS)
  })

  it('through gracefulExitPty: nothing more once the terminal ended', async () => {
    const term = await claudeSession()
    vi.useFakeTimers()
    void gracefulExitPty(SID, 5000)
    killPty(SID)
    vi.advanceTimersByTime(1000)
    expect(term.writes).toEqual(['\x1b'])
  })

  it('through gracefulExitPty: nothing more into a terminal replaced by a new run, and none into the new one', async () => {
    const first = await claudeSession()
    vi.useFakeTimers()
    void gracefulExitPty(SID, 5000)
    const before = h.ptys.length
    try { spawnPty(fakeWin, SID, { cwd: os.tmpdir(), cols: 100, rows: 30 }) } catch { /* registered before any later throw */ }
    expect(h.ptys.length).toBe(before + 1)
    // The new run is the session's terminal now: a spawn that threw before
    // registering it would leave none, and beta's presence-only check would pass.
    expect(isSessionWritable(SID)).toBe(true)
    vi.advanceTimersByTime(1000)
    expect(first.writes).toEqual(['\x1b'])
    const second = h.ptys[before].writes
    expect(second.filter((w) => EXIT_KEYS.includes(w))).toEqual([])
  })

  it('sendExitKeys: Escape at once, Ctrl-C at 100 ms, then /exit and Enter at 300 ms, into the terminal it is handed', async () => {
    const term = await claudeSession()
    vi.useFakeTimers()
    sendExitKeys(SID, term.proc as Run, 'claude')
    expect(term.writes).toEqual(['\x1b'])
    vi.advanceTimersByTime(99)
    expect(term.writes).toEqual(['\x1b'])
    vi.advanceTimersByTime(1)
    expect(term.writes).toEqual(['\x1b', '\x03'])
    vi.advanceTimersByTime(199)
    expect(term.writes).toEqual(['\x1b', '\x03'])
    vi.advanceTimersByTime(1)
    expect(term.writes).toEqual(EXIT_KEYS)
  })

  // Mutation to prove this can fail: type one fixed list (with /exit) into
  // every session, as 4252cbfc did.
  it('through gracefulExitPty: a Codex session gets the keys its provider names, Escape at once, Ctrl-C at 30 ms and again at 1,500 ms, and no /exit', async () => {
    const term = await codexSession()
    vi.useFakeTimers()
    void gracefulExitPty(SID, 5000)
    expect(term.writes).toEqual(['\x1b'])
    vi.advanceTimersByTime(29)
    expect(term.writes).toEqual(['\x1b'])
    vi.advanceTimersByTime(1)
    expect(term.writes).toEqual(['\x1b', '\x03'])
    vi.advanceTimersByTime(1469)
    expect(term.writes).toEqual(['\x1b', '\x03'])
    vi.advanceTimersByTime(1)
    expect(term.writes).toEqual(['\x1b', '\x03', '\x03'])
    vi.advanceTimersByTime(3499)
    expect(term.writes).toEqual(['\x1b', '\x03', '\x03'])
  })

  it('sendExitKeys: a session with no agent gets no key', async () => {
    const term = await claudeSession()
    vi.useFakeTimers()
    sendExitKeys(SID, term.proc as Run, null)
    vi.advanceTimersByTime(1000)
    expect(term.writes).toEqual([])
  })

  it('sendExitKeys: nothing into a terminal that is not the session\'s, and nothing more once the session\'s ended', async () => {
    const a = await claudeSession()
    const A = SID
    const b = await claudeSession()
    const B = SID
    vi.useFakeTimers()
    sendExitKeys(A, b.proc as Run, 'claude')
    vi.advanceTimersByTime(1000)
    expect(a.writes).toEqual([])
    expect(b.writes).toEqual([])
    sendExitKeys(B, b.proc as Run, 'claude')
    expect(b.writes).toEqual(['\x1b'])
    killPty(B)
    vi.advanceTimersByTime(1000)
    expect(b.writes).toEqual(['\x1b'])
  })

  /** A write as node-pty's fails into a process that has died. */
  const pipeGone = (): Error => Object.assign(new Error('write EPIPE'), { code: 'EPIPE' })

  it('sendExitKeys: a key whose write fails is dropped, never thrown out of its timer, and the next is still tried at its time', async () => {
    const term = await claudeSession()
    const proc = term.proc as { write: (d: string) => void }
    const tried: string[] = []
    // The process died after the Escape and its exit is not told yet, so it
    // is still the session's terminal.
    proc.write = (d: string) => { tried.push(d); if (tried.length > 1) throw pipeGone() }
    vi.useFakeTimers()
    expect(() => sendExitKeys(SID, proc as unknown as Run, 'claude')).not.toThrow()
    expect(() => vi.advanceTimersByTime(100)).not.toThrow()
    expect(tried).toEqual(['\x1b', '\x03'])
    expect(() => vi.advanceTimersByTime(200)).not.toThrow()
    expect(tried).toEqual(EXIT_KEYS)
  })

  it('through gracefulExitPty: an Escape whose write fails does not end the quit in an error; the quit ends at its timeout', async () => {
    const term = await claudeSession()
    const proc = term.proc as { write: (d: string) => void }
    const tried: string[] = []
    proc.write = (d: string) => { tried.push(d); throw pipeGone() }
    vi.useFakeTimers()
    let outcome = 'waiting'
    gracefulExitPty(SID, 5000).then(() => { outcome = 'ended' }, () => { outcome = 'failed' })
    await vi.advanceTimersByTimeAsync(4999)
    expect(outcome).toBe('waiting')
    expect(tried).toEqual(EXIT_KEYS)
    await vi.advanceTimersByTimeAsync(1)
    expect(outcome).toBe('ended')
  })
})

describe('the ports: registered once, by the PTY manager, when it loads', () => {
  it('a second registration throws, and every door still types through the first ports', async () => {
    const term = await claudeSession()
    const redirected: string[] = []
    const other = {
      write: (sessionId: string, data: string) => { redirected.push(`${sessionId}:${data}`) },
      run: () => undefined, tmuxWrapped: () => true, providerOf: () => 'codex' as const, isAskSession: () => true,
    }
    expect(() => setSessionInputPorts(other)).toThrow(/already registered/)
    // The first ports' providerOf reads the session as Claude Code's, so the
    // retry is its line and Enter, into its own terminal.
    vi.useFakeTimers()
    submitRetry(SID, 'continue')
    await vi.advanceTimersByTimeAsync(PROMPT_ENTER_DELAY_MS)
    expect(term.writes).toEqual(['continue', '\r'])
    expect(redirected).toEqual([])
  })

  it('before the PTY manager loads, each door that types through a port throws, naming the missing registration, and types nothing', async () => {
    // A fresh copy of the module and what it imports, the PTY manager not
    // among them: nothing it loads registers the ports.
    vi.resetModules()
    const fresh = await import('../../../src/main/session-input')
    const before = allWrites()
    expect(() => fresh.submitRetry(SID, 'continue')).toThrow(/has not registered its ports/)
    expect(() => fresh.submitMarker(SID, MARKER)).toThrow(/has not registered its ports/)
    expect(() => fresh.handOffAskQuestion(fakeWin, SID, 'type this')).toThrow(/has not registered its ports/)
    expect(() => fresh.pasteEnvelope(SID, envelope('type this'))).toThrow(/has not registered its ports/)
    // The fake clock first, so a key the door schedules before it throws is
    // on the clock moved on below.
    vi.useFakeTimers()
    const stub = { write: vi.fn() }
    expect(() => fresh.sendExitKeys(SID, stub as unknown as Run, 'claude')).toThrow(/has not registered its ports/)
    vi.advanceTimersByTime(1000)
    expect(stub.write).not.toHaveBeenCalled()
    expect(allWrites()).toBe(before)
    expect(h.submits).toEqual([])
    expect(h.queued).toEqual([])
  })
})
