// Quitting the app, local sessions.
//
// A quit types exit keys only into a terminal the app itself started a CLI
// in, and since 2.1.3-beta.15 B3 they are the keys that
// CLI's provider package names. A local Claude Code session gets Escape at
// once, Ctrl-C at 100 ms and /exit at 300 ms, as it always did; a local Codex
// session gets Escape at once, Ctrl-C at 30 ms and Ctrl-C again at 1,500 ms,
// and no /exit (red on 4252cbfc, which typed Claude Code's keys into it, the
// times red on 3d447f1d, which typed one Ctrl-C at 100 ms, and on 1251d798,
// whose second Ctrl-C came at 1,100 ms), and none of the rest once its
// terminal has ended. A terminal tab (and a session's partner
// terminal, which is one too) runs whatever the user started in it: it is
// closed, and nothing is typed into it. The remote side of the same rule is in
// tests/unit/sessions/teardown-ledger-helpers.test.ts.
//
// The real spawnPty and gracefulExitPty over the real registry, with the
// Claude Code package as the app ships it and a stand-in session that hands
// back a fixed shell (the mock stack of pty-local-launch-registry.test.ts),
// and the Codex package the same way, with a stand-in for its prepared launch.
// node-pty records, nothing is started, and any other program a child-process
// call asks for is recorded and refused.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

interface StandInPty { writes: string[]; kills: number; exits: Array<(e: { exitCode: number }) => void> }
const h = vi.hoisted(() => ({
  root: '',
  ptys: [] as StandInPty[],
  /** Any program a child-process call asked for (refused, never run). */
  otherChildren: [] as string[],
  /** The holder's screen read of a tab the session helper holds (HelperPty.screenRead), or none: a tab node-pty started has none. */
  screenRead: undefined as (() => Promise<unknown>) | undefined,
  /** Every line the app's log was given. */
  logs: [] as string[],
}))

vi.mock('electron', () => ({
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => [] }),
  nativeTheme: { shouldUseDarkColors: false, on() {} },
  app: { getPath: () => os.tmpdir(), getAppPath: () => process.cwd(), getVersion: () => '0.0.0-test', on: () => {}, quit: () => {} },
  ipcMain: { handle: () => {}, on: () => {} },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
}))
vi.mock('node-pty', () => ({
  spawn: (file: string) => {
    const rec: StandInPty = { writes: [], kills: 0, exits: [] }
    h.ptys.push(rec)
    return { pid: 4747, cols: 80, rows: 24, process: file,
      get screenRead() { return h.screenRead },
      onData: () => ({ dispose() {} }),
      onExit: (cb: (e: { exitCode: number }) => void) => { rec.exits.push(cb); return { dispose() {} } },
      write(d: string) { rec.writes.push(String(d)) }, resize() {}, kill() { rec.kills++ }, pause() {}, resume() {}, clear() {} }
  },
}))
// No program is started here: every child-process call is recorded and refused
// (afterEach checks there was none).
vi.mock('child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('child_process')>()
  const refuse = (file: unknown): never => { h.otherChildren.push(String(file)); throw new Error('no program is started in this test') }
  return {
    ...real,
    execFile: ((file: string, _args: string[], _opts: unknown, cb?: (err: Error | null, stdout: string) => void) => {
      h.otherChildren.push(String(file))
      setTimeout(() => cb?.(new Error('no program is started in this test'), ''), 0)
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
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: (m: string) => { h.logs.push(m) }, logWarn: () => {}, logError: () => {}, logDebug: () => {} }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.root, getDataDirectory: () => h.root, registerSetupHandlers: () => {}, writeCliSetupPty: () => {} }))
vi.mock('../../../src/main/logging/logging-service', () => ({ getLogSupervisor: () => null, getTranscriptBinder: () => null }))
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../src/main/conductor-mcp-server')>()), getConductorMcpPort: () => 0 }))
// No Claude CLI is asked for its version.
vi.mock('../../../src/main/claude-cli-version', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/claude-cli-version')>()),
  ensureClaudeCliVersion: () => {},
  probeClaudeCliVersion: async () => null,
}))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/canvas/canvas-plugin', () => ({ ensureCanvasPlugin: () => null }))
vi.mock('../../../src/main/hooks', () => ({ getGateway: () => null, isExactBindSourceActive: () => true }))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => {} }))
vi.mock('../../../src/main/hooks/per-session-settings', () => ({
  writeLocalSessionSettings: () => null, removeLocalSessionSettings: () => {},
  writeLocalSessionMcpConfig: () => null, removeLocalSessionMcpConfig: () => {}, removeLocalSessionStatusUrl: () => {},
}))
vi.mock('../../../src/main/claude-account-identity', () => ({
  captureClaudeAccount: () => {}, clearClaudeAccount: () => {}, getAccountIdentity: () => null, pushAccountIdentity: () => {}, startWatchingAccountIdentity: () => {}, stopWatchingAccountIdentity: () => {}, getWatchedProfileId: () => null,
}))
vi.mock('../../../src/main/session-registry', () => ({ updateSessionMeta: () => {}, clearSessionMeta: () => {}, markPtySessionAlive: () => {}, markPtySessionGone: () => {}, isPtySessionLive: () => true }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: () => ({}),
  readConfigChecked: () => ({ value: {}, outcome: 'ok' }),
  getConfigDir: () => h.root,
}))
// No account: these launches run outside any account's folders, and nothing of
// a real account is read or changed.
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  getPrimaryProfileId: () => null,
  setupProfileLinks: () => {}, syncPrimaryCredentialsWithGlobal: () => {}, backupProfileHomeToCanonical: () => {},
  checkProfileCredentialFolders: () => Promise.resolve(),
  withProfileHome: (env: Record<string, string>) => ({ ...env }),
}))
// Main's accounts service: none.
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => null }))
// A Codex launch stages no canvas skills and designates no worktree here.
vi.mock('../../../src/main/canvas/codex-canvas-launch', () => ({ prepareCodexCanvasLaunch: () => ({ designatedWorktree: null, guidance: null }) }))

const { spawnPty, killPty, gracefulExitPty } = await import('../../../src/main/pty-manager')
const { registerProviderPackage, _resetProviderRegistryForTest } = await import('../../../src/main/providers/core')
const { createClaudePackage } = await import('../../../src/main/providers/claude')
const { createCodexPackage } = await import('../../../src/main/providers/codex')

const win = { webContents: { send: () => {} }, isDestroyed: () => false } as never
const CLAUDE_EXIT_KEYS = ['\x1b', '\x03', '/exit\r']
const CODEX_EXIT_KEYS = ['\x1b', '\x03', '\x03']
const ids = ['quit-claude', 'quit-codex', 'quit-tab', 'quit-tab-command']
let project = ''

/** The Claude Code package as the app ships it, with a stand-in session. */
function registerClaude(): void {
  const real = createClaudePackage()
  const session = Object.assign(Object.create(Object.getPrototypeOf(real.session) as object), real.session, {
    resolveBinary: () => ({ cmd: 'claude', args: [] }),
    buildSpawnCommand: () => ({ cmd: 'stand-in-shell', args: [], env: {} }),
    ingestSessionTelemetry: () => ({ stop() {} }),
  })
  _resetProviderRegistryForTest()
  registerProviderPackage({ ...real, session, capabilities: { ...real.capabilities, 'session.launch': { state: 'supported' } } })
}

/** The Codex package as the app ships it, beside Claude Code's, with a
 *  stand-in session. Its home is this test's own folder and it is handed no
 *  environment: nothing of the real one is read. */
function registerCodex(): void {
  const real = createCodexPackage({ hostHome: { env: {}, homeDir: h.root } })
  const session = Object.assign(Object.create(Object.getPrototypeOf(real.session) as object), real.session, {
    buildSpawnCommand: () => ({ cmd: 'stand-in-cli', args: [], env: {} }),
    ingestSessionTelemetry: () => ({ stop() {} }),
    runScreen: undefined,
  })
  registerProviderPackage({ ...real, session, capabilities: { ...real.capabilities, 'session.launch': { state: 'supported' } } })
}

/** What pty:spawn prepares for a Codex session, as a stand-in: a lease that
 *  only records its release, an executable that is never started, and an
 *  explicit environment. */
function preparedLaunch(): { lease: { accountId: string; release: () => void }; executable: string; env: Record<string, string>; sessionsDir: string; home: string } {
  const home = path.join(h.root, 'cli-home')
  return { lease: { accountId: 'stand-in-account', release: () => {} }, executable: 'stand-in-cli', env: { CODEX_HOME: home }, sessionsDir: path.join(home, 'sessions'), home }
}

/** Ask for the quit-time exit of `id` and report what was typed into its
 *  terminal at each of `marks` (ms from the quit's start, rising, all before
 *  its 5 s timeout). Nothing told it to end. */
function typedAt(id: string, marks: number[]): string[][] {
  const pty = h.ptys[h.ptys.length - 1]
  pty.writes.length = 0
  void gracefulExitPty(id, 5000)
  let now = 0
  const seen = marks.map((at) => { vi.advanceTimersByTime(at - now); now = at; return [...pty.writes] })
  expect(pty.kills).toBe(0)
  // The PTY reports its end, which is what settles the quit.
  for (const cb of pty.exits.slice()) cb({ exitCode: 0 })
  return seen
}

/** Ask for the quit-time exit of `id`, let its keys' timers run (2 s, past
 *  the last key and before the 5 s timeout), and report what was typed into
 *  its terminal and how often it was told to end. */
function quit(id: string): { typed: string[]; kills: number } {
  const pty = h.ptys[h.ptys.length - 1]
  pty.writes.length = 0
  void gracefulExitPty(id, 5000)
  vi.advanceTimersByTime(2000)
  const seen = { typed: [...pty.writes], kills: pty.kills }
  // The PTY reports its end, which is what settles the quit.
  for (const cb of pty.exits.slice()) cb({ exitCode: 0 })
  return seen
}

beforeEach(() => {
  vi.useFakeTimers()
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pty-quit-keys-')))
  project = path.join(h.root, 'project')
  fs.mkdirSync(project, { recursive: true })
  h.ptys.length = 0
  h.otherChildren.length = 0
  h.screenRead = undefined
  h.logs.length = 0
  registerClaude()
})
afterEach(() => {
  for (const id of ids) { try { killPty(id) } catch { /* not started */ } }
  _resetProviderRegistryForTest()
  vi.clearAllTimers()
  vi.useRealTimers()
  // TEST CLEANUP GUARD: only this test's own folder under the temp folder.
  if (path.basename(h.root).startsWith('pty-quit-keys-') && path.dirname(h.root) === fs.realpathSync.native(os.tmpdir())) {
    fs.rmSync(h.root, { recursive: true, force: true })
  }
  expect(h.otherChildren).toEqual([])
})

describe('quitting the app with local sessions open', () => {
  // Mutation to prove this can fail: close every session without the keys.
  it('a local Claude Code session still gets Escape, Ctrl-C and /exit', () => {
    spawnPty(win, 'quit-claude', { cwd: project })
    vi.advanceTimersByTime(1000)
    expect(h.ptys).toHaveLength(1)
    const { typed, kills } = quit('quit-claude')
    expect(typed).toEqual(CLAUDE_EXIT_KEYS)
    expect(kills).toBe(0)
  })

  it('the Claude Code package\'s keys at their times: Escape at once, Ctrl-C at 100 ms, /exit and Enter at 300 ms', () => {
    spawnPty(win, 'quit-claude', { cwd: project })
    vi.advanceTimersByTime(1000)
    expect(typedAt('quit-claude', [0, 99, 100, 299, 300, 4999])).toEqual([
      ['\x1b'], ['\x1b'], ['\x1b', '\x03'], ['\x1b', '\x03'], CLAUDE_EXIT_KEYS, CLAUDE_EXIT_KEYS,
    ])
  })

  // Mutation to prove these can fail: type Claude Code's keys into every
  // session, as 4252cbfc did; or Codex's as 3d447f1d named them (one Ctrl-C,
  // at 100 ms). The timing test alone also goes red with the second Ctrl-C at
  // 1,100 ms, as 1251d798 had it (the first test reads no times).
  it('a local Codex session gets the Codex package\'s keys: Escape, Ctrl-C and Ctrl-C again, and no /exit', () => {
    registerCodex()
    spawnPty(win, 'quit-codex', { cwd: project, provider: 'codex', codexOptions: { permissionsPreset: 'standard' }, codexLaunch: preparedLaunch() } as never)
    vi.advanceTimersByTime(1000)
    expect(h.ptys).toHaveLength(1)
    const { typed, kills } = quit('quit-codex')
    expect(typed).toEqual(CODEX_EXIT_KEYS)
    expect(kills).toBe(0)
  })

  it('the Codex package\'s keys at their times: Escape at once, Ctrl-C at 30 ms, Ctrl-C again at 1,500 ms, then nothing up to the timeout', () => {
    registerCodex()
    spawnPty(win, 'quit-codex', { cwd: project, provider: 'codex', codexOptions: { permissionsPreset: 'standard' }, codexLaunch: preparedLaunch() } as never)
    vi.advanceTimersByTime(1000)
    expect(typedAt('quit-codex', [0, 29, 30, 1499, 1500, 4999])).toEqual([
      ['\x1b'], ['\x1b'], ['\x1b', '\x03'], ['\x1b', '\x03'], CODEX_EXIT_KEYS, CODEX_EXIT_KEYS,
    ])
  })

  // Mutation to prove this can fail: drop sendExitKeys' check that the
  // terminal is still the session's (the second Ctrl-C then goes into a run
  // that has ended).
  it('a local Codex session that ended before 1,500 ms gets no second Ctrl-C, and its quit ends without a kill', () => {
    registerCodex()
    spawnPty(win, 'quit-codex', { cwd: project, provider: 'codex', codexOptions: { permissionsPreset: 'standard' }, codexLaunch: preparedLaunch() } as never)
    vi.advanceTimersByTime(1000)
    const pty = h.ptys[h.ptys.length - 1]
    pty.writes.length = 0
    void gracefulExitPty('quit-codex', 5000)
    vi.advanceTimersByTime(30)
    expect(pty.writes).toEqual(['\x1b', '\x03'])
    // Codex at its composer ends about 230 ms after a Ctrl-C (measured), and
    // the PTY reports its end.
    vi.advanceTimersByTime(230)
    for (const cb of pty.exits.slice()) cb({ exitCode: 0 })
    vi.advanceTimersByTime(4740)
    expect(pty.writes).toEqual(['\x1b', '\x03'])
    expect(pty.kills).toBe(0)
  })

  // Mutation to prove this can fail: the backstop at 1,100 ms, as 1251d798
  // had it (it lands in a Codex that is still shutting down, and Windows then
  // reports Codex's end as a Ctrl-C exit, which the run log records as crashed).
  it('a local Codex session still shutting down at 1,162 ms gets no second Ctrl-C (at Hooks review an early Ctrl-C ended Codex up to 1,163 ms after the Escape)', () => {
    registerCodex()
    spawnPty(win, 'quit-codex', { cwd: project, provider: 'codex', codexOptions: { permissionsPreset: 'standard' }, codexLaunch: preparedLaunch() } as never)
    vi.advanceTimersByTime(1000)
    const pty = h.ptys[h.ptys.length - 1]
    pty.writes.length = 0
    void gracefulExitPty('quit-codex', 5000)
    vi.advanceTimersByTime(1162)
    expect(pty.writes).toEqual(['\x1b', '\x03'])
    // The slowest end measured after an early Ctrl-C: the PTY reports it.
    vi.advanceTimersByTime(1)
    for (const cb of pty.exits.slice()) cb({ exitCode: 0 })
    vi.advanceTimersByTime(3837)
    expect(pty.writes).toEqual(['\x1b', '\x03'])
    expect(pty.kills).toBe(0)
  })

  // Mutation to prove these can fail: type the exit keys into every session,
  // as before this change.
  it('a terminal tab gets nothing typed into it: it is closed', () => {
    spawnPty(win, 'quit-tab', { shellOnly: true, cwd: project })
    vi.advanceTimersByTime(1000)
    expect(h.ptys).toHaveLength(1)
    const { typed, kills } = quit('quit-tab')
    expect(typed).toEqual([])
    expect(kills).toBe(1)
  })

  it('a terminal tab that ran the user\'s own first command is closed the same way', () => {
    spawnPty(win, 'quit-tab-command', { shellOnly: true, cwd: project, terminalOptions: { command: 'htop' } } as never)
    vi.advanceTimersByTime(1000)
    expect(h.ptys).toHaveLength(1)
    const { typed, kills } = quit('quit-tab-command')
    expect(typed).toEqual([])
    expect(kills).toBe(1)
  })
})

// Issue 803: a Claude Code with background work running does not end on
// /exit. It asks "Background work is running" (1. Exit and stop tasks, 2. Move
// to background and exit, 3. Stay) and waits, so a quit waited out its 5 s cap
// and killed the tab (CI run 50233665447: nothing ended within 8 s; every
// other state ended 376-395 ms after the first key). The Claude Code package
// now adds Enter as its own write at 800 ms, tried again at 1,600, 2,400, 3,200
// and 4,000 ms (a Claude Code on a loaded quit ends 1.2-4.5 s after its first key
// without a question, so a question can be drawn late), typed at most once, and only when the tab's held screen (the holder's read,
// HelperPty.screenRead) shows that question with "Exit and stop tasks" marked.
// A tab with no held screen, a read that fails and a run that has ended get
// nothing more. Red on 05fa7f578: the three keys, never a fourth.
// Mutations to prove these can fail: type Enter without reading the screen
// (the prompt case goes red), read it once only (the late question goes red),
// drop the once-only guard (the repeat case goes red), drop the live check
// after the read (the ended-run case goes red).
describe('quitting with a Claude Code that asks about its background work', () => {
  const POINTER = String.fromCharCode(0x276f)
  const NBSP = String.fromCharCode(0xa0)
  const DOT = String.fromCharCode(0xb7)
  const rule = String.fromCharCode(0x2500).repeat(60)
  const heldRows = (text: string[]): unknown => ({
    cols: 120, rows: 30, cut: false, title: '', cursor: { row: 0, col: 0 },
    lines: Array.from({ length: 30 }, (_, i) => { const t = text[i] ?? ''; return { text: t, typed: t, inverse: '', width: 120, end: t.length } }),
  })
  const marked = (n: 1 | 2 | 3): string[] => [
    '  Ran 1 shell command',
    `  ${String.fromCharCode(0x273b)} Baked for 0s ${DOT} 1 shell still running`,
    String.fromCharCode(0x2594).repeat(60),
    '  Background work is running',
    '  The following will stop when you exit:',
    `  shell ${DOT} qx background`,
    n === 1 ? `  ${POINTER}${NBSP}1. Exit and stop tasks` : '    1. Exit and stop tasks',
    n === 2 ? `  ${POINTER}${NBSP}2. Move to background and exit` : '    2. Move to background and exit',
    n === 3 ? `  ${POINTER}${NBSP}3. Stay` : '    3. Stay',
    `  enter to confirm ${DOT} esc to cancel`,
  ]
  const QUESTION = heldRows(marked(1))
  const PROMPT = heldRows(['  Ran 1 shell command', rule, '>', rule, `  ${String.fromCharCode(0x23f5).repeat(2)} auto mode on`])
  /** A held tab whose screen read answers `answers` in turn (the last one again after), counting its reads. */
  function hold(...answers: unknown[]): { reads: () => number } {
    let n = 0
    h.screenRead = () => { const a = answers[Math.min(n, answers.length - 1)]; n++; return a instanceof Error ? Promise.reject(a) : Promise.resolve(a) }
    return { reads: () => n }
  }
  /** `typedAt` for a quit whose keys read the screen: each mark awaits what the timers asked for. */
  async function typedAtAsync(id: string, marks: number[]): Promise<string[][]> {
    const pty = h.ptys[h.ptys.length - 1]
    pty.writes.length = 0
    void gracefulExitPty(id, 5000)
    let now = 0
    const seen: string[][] = []
    for (const at of marks) { await vi.advanceTimersByTimeAsync(at - now); now = at; seen.push([...pty.writes]) }
    expect(pty.kills).toBe(0)
    for (const cb of pty.exits.slice()) cb({ exitCode: 0 })
    return seen
  }
  const WITH_ENTER = [...CLAUDE_EXIT_KEYS, '\r']

  it('a held tab whose screen shows the question gets Enter as its own write at 800 ms, once, and its screen is read once', async () => {
    spawnPty(win, 'quit-claude', { cwd: project })
    vi.advanceTimersByTime(1000)
    const held = hold(QUESTION)
    expect(await typedAtAsync('quit-claude', [0, 299, 300, 799, 800, 1599, 1600, 2400, 4999])).toEqual([
      ['\x1b'], ['\x1b', '\x03'], CLAUDE_EXIT_KEYS, CLAUDE_EXIT_KEYS, WITH_ENTER, WITH_ENTER, WITH_ENTER, WITH_ENTER, WITH_ENTER,
    ])
    // Not read before its time, and not again once Enter was typed.
    expect(held.reads()).toBe(1)
  })

  it('a held tab whose screen shows the prompt gets nothing more, and its screen is read at 800, 1,600, 2,400, 3,200 and 4,000 ms only', async () => {
    spawnPty(win, 'quit-claude', { cwd: project })
    vi.advanceTimersByTime(1000)
    const held = hold(PROMPT)
    expect(await typedAtAsync('quit-claude', [799, 800, 1600, 2400, 3200, 4000, 4999])).toEqual([
      CLAUDE_EXIT_KEYS, CLAUDE_EXIT_KEYS, CLAUDE_EXIT_KEYS, CLAUDE_EXIT_KEYS, CLAUDE_EXIT_KEYS, CLAUDE_EXIT_KEYS, CLAUDE_EXIT_KEYS,
    ])
    expect(held.reads()).toBe(5)
  })

  it('a held tab whose question comes late is answered at the retry that finds it (1,600, 2,400, 3,200 or 4,000 ms), once', async () => {
    // The question drawn at the 2nd, 3rd, 4th and 5th read: the 3.2 s and 4 s cases are what a loaded quit needs
    // (tabs that ended by themselves took up to 4.5 s from their first key on the owner's PC).
    const TRIES = [800, 1600, 2400, 3200, 4000]
    for (const k of [1, 2, 3, 4]) {
      vi.clearAllTimers()
      spawnPty(win, 'quit-claude', { cwd: project })
      vi.advanceTimersByTime(1000)
      const held = hold(...Array<unknown>(k).fill(PROMPT), QUESTION)
      expect(await typedAtAsync('quit-claude', [TRIES[k] - 1, TRIES[k], 4999]), `the question at read ${k + 1}`).toEqual([
        CLAUDE_EXIT_KEYS, WITH_ENTER, WITH_ENTER,
      ])
      expect(held.reads(), `reads when the question is at read ${k + 1}`).toBe(k + 1)
    }
  })

  it('the screen shows the question with another choice marked ("Move to background and exit", "Stay"): no Enter', async () => {
    for (const n of [2, 3] as const) {
      spawnPty(win, 'quit-claude', { cwd: project })
      vi.advanceTimersByTime(1000)
      hold(heldRows(marked(n)))
      expect(await typedAtAsync('quit-claude', [4999])).toEqual([CLAUDE_EXIT_KEYS])
    }
  })

  it('a tab with no held screen (node-pty started it) gets nothing more, at any time up to the timeout', async () => {
    spawnPty(win, 'quit-claude', { cwd: project })
    vi.advanceTimersByTime(1000)
    h.screenRead = undefined
    expect(await typedAtAsync('quit-claude', [800, 1600, 2400, 3200, 4000, 4999])).toEqual([
      CLAUDE_EXIT_KEYS, CLAUDE_EXIT_KEYS, CLAUDE_EXIT_KEYS, CLAUDE_EXIT_KEYS, CLAUDE_EXIT_KEYS, CLAUDE_EXIT_KEYS,
    ])
  })

  it('a screen read that fails is no error and no Enter, at each try, and the quit still ends at its timeout', async () => {
    spawnPty(win, 'quit-claude', { cwd: project })
    vi.advanceTimersByTime(1000)
    const held = hold(new Error('no connection reads its holder\'s screen now'))
    const pty = h.ptys[h.ptys.length - 1]
    pty.writes.length = 0
    let outcome = 'waiting'
    gracefulExitPty('quit-claude', 5000).then(() => { outcome = 'ended' }, () => { outcome = 'failed' })
    await vi.advanceTimersByTimeAsync(4999)
    expect(pty.writes).toEqual(CLAUDE_EXIT_KEYS)
    expect(held.reads()).toBe(5)
    expect(outcome).toBe('waiting')
    await vi.advanceTimersByTimeAsync(1)
    expect(outcome).toBe('ended')
    expect(pty.kills).toBe(1)
  })

  it('a run that ended before 800 ms gets no read and no Enter', async () => {
    spawnPty(win, 'quit-claude', { cwd: project })
    vi.advanceTimersByTime(1000)
    const held = hold(QUESTION)
    const pty = h.ptys[h.ptys.length - 1]
    pty.writes.length = 0
    void gracefulExitPty('quit-claude', 5000)
    await vi.advanceTimersByTimeAsync(500)
    for (const cb of pty.exits.slice()) cb({ exitCode: 0 })
    await vi.advanceTimersByTimeAsync(4400)
    expect(pty.writes).toEqual(CLAUDE_EXIT_KEYS)
    expect(held.reads()).toBe(0)
  })

  it('a run that ended while its screen was being read gets no Enter', async () => {
    spawnPty(win, 'quit-claude', { cwd: project })
    vi.advanceTimersByTime(1000)
    let answer: (rows: unknown) => void = () => {}
    h.screenRead = () => new Promise((resolve) => { answer = resolve })
    const pty = h.ptys[h.ptys.length - 1]
    pty.writes.length = 0
    void gracefulExitPty('quit-claude', 5000)
    await vi.advanceTimersByTimeAsync(800)
    for (const cb of pty.exits.slice()) cb({ exitCode: 0 })
    answer(QUESTION)
    await vi.advanceTimersByTimeAsync(4000)
    expect(pty.writes).toEqual(CLAUDE_EXIT_KEYS)
  })

  it('a Codex session is not given Enter, whatever its held screen shows', async () => {
    registerCodex()
    spawnPty(win, 'quit-codex', { cwd: project, provider: 'codex', codexOptions: { permissionsPreset: 'standard' }, codexLaunch: preparedLaunch() } as never)
    vi.advanceTimersByTime(1000)
    const held = hold(QUESTION)
    expect(await typedAtAsync('quit-codex', [4999])).toEqual([CODEX_EXIT_KEYS])
    expect(held.reads()).toBe(0)
  })

  it('a terminal tab is closed with nothing typed and its screen never read', async () => {
    spawnPty(win, 'quit-tab', { shellOnly: true, cwd: project })
    vi.advanceTimersByTime(1000)
    const held = hold(QUESTION)
    const pty = h.ptys[h.ptys.length - 1]
    pty.writes.length = 0
    void gracefulExitPty('quit-tab', 5000)
    await vi.advanceTimersByTimeAsync(4000)
    expect(pty.writes).toEqual([])
    expect(pty.kills).toBe(1)
    expect(held.reads()).toBe(0)
  })

  // The beta's log is where the reader is proved on real held screens, so a tab the 5 s cap kills without an
  // answer says why in one line of counts: the tries made, the reads that failed, and whether the question's
  // title was on any screen read (a yes or no, never a row). A reader that reads false on a real question
  // is "0 reads failed, the title was on a screen read"; a usage-limit screen or a prompt is "was not".
  // Mutation to prove these can fail: do not log it at the cap (the first three go red); log it for a tab
  // that was answered (the answered case goes red).
  describe('the line a capped tab leaves', () => {
    const capLines = (): string[] => h.logs.filter((l) => l.startsWith('[quit-keys]') && l.includes('the cap ended'))
    const STAY = heldRows(marked(3))
    /** Quit `id` with its tab never ending: the cap (5 s) ends it. */
    async function capped(id: string): Promise<void> {
      const pty = h.ptys[h.ptys.length - 1]
      pty.writes.length = 0
      void gracefulExitPty(id, 5000)
      await vi.advanceTimersByTimeAsync(5000)
    }

    it('a tab at its prompt: killed at the cap, one line: 5 tries, 0 reads failed, the title not seen', async () => {
      spawnPty(win, 'quit-claude', { cwd: project })
      vi.advanceTimersByTime(1000)
      hold(PROMPT)
      await capped('quit-claude')
      expect(h.ptys[0].kills).toBe(1)
      expect(h.logs.filter((l) => l.includes('Graceful exit timeout for quit-claude'))).toHaveLength(1)
      expect(capLines()).toHaveLength(1)
      expect(capLines()[0]).toContain('quit-claude')
      expect(capLines()[0]).toMatch(/5 tries, 0 reads failed, the question's title was not on a screen read/)
      expect(capLines()[0]).not.toContain('Ran 1 shell command')
    })

    it('a tab whose question shows Stay marked: the title was seen, and no Enter went in', async () => {
      spawnPty(win, 'quit-claude', { cwd: project })
      vi.advanceTimersByTime(1000)
      hold(STAY)
      await capped('quit-claude')
      expect(h.ptys[0].writes).toEqual(CLAUDE_EXIT_KEYS)
      expect(capLines()).toHaveLength(1)
      expect(capLines()[0]).toMatch(/5 tries, 0 reads failed, the question's title was on a screen read/)
      expect(capLines()[0]).not.toContain('qx background')
    })

    it('a tab with no held screen (node-pty started it): every try a failed read', async () => {
      spawnPty(win, 'quit-claude', { cwd: project })
      vi.advanceTimersByTime(1000)
      h.screenRead = undefined
      await capped('quit-claude')
      expect(capLines()).toHaveLength(1)
      expect(capLines()[0]).toMatch(/5 tries, 5 reads failed, the question's title was not on a screen read/)
    })

    it('a tab that was answered and still did not end at the cap leaves no such line, and one that ended by itself none', async () => {
      spawnPty(win, 'quit-claude', { cwd: project })
      vi.advanceTimersByTime(1000)
      hold(QUESTION)
      await capped('quit-claude')
      expect(h.ptys[0].writes).toEqual(WITH_ENTER)
      expect(capLines()).toEqual([])
      h.logs.length = 0
      spawnPty(win, 'quit-claude', { cwd: project })
      vi.advanceTimersByTime(1000)
      hold(PROMPT)
      const pty = h.ptys[h.ptys.length - 1]
      void gracefulExitPty('quit-claude', 5000)
      await vi.advanceTimersByTimeAsync(500)
      for (const cb of pty.exits.slice()) cb({ exitCode: 0 })
      await vi.advanceTimersByTimeAsync(5000)
      expect(capLines()).toEqual([])
    })

    it('a Codex session and a terminal tab leave no such line', async () => {
      registerCodex()
      spawnPty(win, 'quit-codex', { cwd: project, provider: 'codex', codexOptions: { permissionsPreset: 'standard' }, codexLaunch: preparedLaunch() } as never)
      vi.advanceTimersByTime(1000)
      hold(QUESTION)
      await capped('quit-codex')
      spawnPty(win, 'quit-tab', { shellOnly: true, cwd: project })
      vi.advanceTimersByTime(1000)
      await capped('quit-tab')
      expect(capLines()).toEqual([])
    })
  })
})
