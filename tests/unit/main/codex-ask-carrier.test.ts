// [host] WP2 PR 4, P4.3 (row 53): Ask Conductor's question on Codex, main's
// side (src/main/pty-manager.ts), through the REAL spawnPty with a fake
// registered Codex provider (the rest of main mocked, as
// pty-codex-provider-port.test.ts does):
//  - every Ask launch gets the help folder's scope (askProjectDocMaxBytes);
//  - the question goes to the builder, and when the builder did not carry it
//    on argv (the npm .cmd route, an exact resume, the picker) main types it
//    through the run's pane and its submit primitive, never as a raw write;
//  - characters Codex's prompt drops are removed first and the dock is told
//    how many, before anything is typed (question 6, default A); a question
//    that is not sent is said, with why;
//  - the logs name the question by its length only;
//  - a live Ask tab's question (handOffAskQuestion) goes the same way, and
//    only to a running Codex session that launched as Ask;
//  - end to end with the real pane: nothing is typed while Codex shows its
//    folder-trust prompt, and the question is typed at the ready composer.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import * as os from 'os'
import * as path from 'path'

type Notice = { channel: string; payload: Record<string, unknown> }
const h = vi.hoisted(() => ({
  onData: [] as Array<(d: string) => void>,
  ptyWrites: [] as string[],
  onPtyWrite: null as ((d: string) => void) | null,
  infos: [] as string[],
  sent: [] as Notice[],
  built: [] as Array<Record<string, unknown>>,
  events: [] as string[],
  submits: [] as Array<{ sessionId: string; text: string; readyWaitMs: number }>,
  submitAnswer: { delivered: true } as Record<string, unknown>,
  carried: false,
  provider: {} as Record<string, unknown>,
}))

vi.mock('node-pty', () => ({
  spawn: () => ({
    pid: 7200, process: 'codex',
    onData: (cb: (d: string) => void) => { h.onData.push(cb); return { dispose: () => {} } },
    onExit: () => ({ dispose: () => {} }),
    write: (d: string) => { h.ptyWrites.push(d); h.onPtyWrite?.(d) },
    resize: () => {}, kill: () => {},
  }),
}))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => '/res', getDataDirectory: () => '/res', registerSetupHandlers: () => {}, writeCliSetupPty: () => {} }))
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
// Since 2.1.3-beta.18 section 4 the Ask door reaches the run screen through
// the Codex package's door members, built here over the provider's fake one.
vi.mock('../../../src/main/providers', async () => (await import('../../helpers/provider-package-parts')).withProviderPackageParts(await (async () => {
  const { codexDoorMembers } = await import('../../../src/main/providers/codex/run-screen-doors')
  const withDoors = (p: Record<string, unknown> | undefined): Record<string, unknown> | undefined => {
    const rs = p?.runScreen as Record<string, unknown> | undefined
    return rs ? { ...p, runScreen: { ...rs, ...codexDoorMembers(rs as never) } } : p
  }
  return { providerCapability: () => ({ enabled: true }), getProvider: () => withDoors(h.provider) }
})()))
await (await import('../../helpers/provider-package-parts')).loadProviderPackageParts()
vi.mock('../../../src/main/canvas/codex-canvas-launch', () => ({ prepareCodexCanvasLaunch: () => ({ designatedWorktree: null, guidance: null }) }))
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

const { spawnPty, killPty } = await import('../../../src/main/pty-manager')
const { handOffAskQuestion, ASK_READY_WAIT_MS } = await import('../../../src/main/session-input')
const { FIRST_COMMAND_WAIT_MS } = await import('../../../src/main/session-input/first-command')
const { askConductorProjectDocMaxBytes } = await import('../../../src/main/help-workspace')
const { IPC, ptyPlanModeNoteChannel } = await import('../../../src/shared/ipc-channels')
const { codexPromptKeeps } = await import('../../../src/shared/codex-screen')
const screen = await import('../../../src/main/providers/codex/session-screen')
type SpawnOpts = NonNullable<Parameters<typeof spawnPty>[2]>

const fakeWin = {
  isDestroyed: () => false,
  webContents: { send: (channel: string, payload: unknown) => {
    if (channel === ptyPlanModeNoteChannel(SID)) h.events.push(`plan note ${String(payload)}`)
    if (channel === IPC.ASK_CONDUCTOR_NOTICE) { h.sent.push({ channel, payload: payload as Record<string, unknown> }); h.events.push(`notice ${(payload as { kind: string }).kind}`) }
  } },
} as unknown as Parameters<typeof spawnPty>[0]
const HOME = path.resolve(os.tmpdir(), 'ccc-ask-home')
const launch = () => ({ lease: { release: vi.fn() }, executable: '/proven/codex', env: { CODEX_HOME: HOME }, sessionsDir: path.join(HOME, 'sessions'), home: HOME }) as unknown as SpawnOpts['codexLaunch']
const EMOJI = String.fromCodePoint(0x1f680)
let seq = 0
let SID = ''
const start = (extra: Partial<SpawnOpts> = {}): void => {
  spawnPty(fakeWin, SID, { cwd: os.tmpdir(), cols: 100, rows: 30, provider: 'codex', codexOptions: { permissionsPreset: 'standard' }, codexLaunch: launch(), ...extra })
}
const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** A registered Codex provider whose builder carries the question on argv only when told. */
function fakeProvider(): Record<string, unknown> {
  return {
    resolveBinary: () => ({ cmd: 'claude', source: 'system' }), // WP2 PR 4: the local launch resolves Claude through the provider
    buildSpawnCommand: (opts: Record<string, unknown>) => {
      h.built.push(opts)
      return h.carried
        ? { cmd: '/proven/codex', args: ['--', String(opts.askPrompt)], env: {}, logLine: `-- <question, ${[...String(opts.askPrompt)].length} characters>`, askPromptOnArgv: true }
        : { cmd: '/proven/codex', args: [], env: {}, logLine: '--sandbox workspace-write' }
    },
    ingestSessionTelemetry: () => ({ stop: () => {} }),
    runScreen: {
      open: () => {}, feed: () => {}, resize: () => {}, close: () => {},
      has: () => true,
      submit: async (sessionId: string, text: string, opts: { readyWaitMs: number }) => { h.events.push('submit'); h.submits.push({ sessionId, text, readyWaitMs: opts.readyWaitMs }); return h.submitAnswer },
    },
  }
}

beforeEach(() => {
  SID = `askc${String(++seq).padStart(20, '0')}`
  h.onData = []
  h.ptyWrites = []
  h.onPtyWrite = null
  h.infos = []
  h.sent = []
  h.built = []
  h.events = []
  h.submits = []
  h.submitAnswer = { delivered: true }
  h.carried = false
  h.provider = fakeProvider()
})

// 2.1.3-beta.42: the launch builder is told the version of the program it
// runs, on every system (the line of a session with nothing of the app's that
// runs Codex embedded depends on it).
describe('every local launch carries the version of the program it runs', () => {
  it('[host] as the last check of that program read it, and none for one not checked', async () => {
    const { noteCodexProven } = await import('../../../src/main/providers/codex/discovery')
    // Off Windows, where no sandbox is read from the program: the version goes all the same.
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
    Object.defineProperty(process, 'platform', { value: 'linux', configurable: true })
    try {
      noteCodexProven({ state: 'found', executable: '/proven/codex', version: '0.179.0' } as never)
      start()
      expect((h.built[0].codexSandbox as { version?: string | null }).version).toBe('0.179.0')
      killPty(SID)
      noteCodexProven({ state: 'found', executable: '/another/codex', version: '0.179.0' } as never)
      SID = `askc${String(++seq).padStart(20, '0')}`
      start()
      expect((h.built[1].codexSandbox as { version?: string | null }).version ?? null).toBeNull()
      killPty(SID)
    } finally {
      noteCodexProven({ state: 'not-found' } as never)
      Object.defineProperty(process, 'platform', platform)
    }
  })
})

describe('every Ask launch scopes the help folder\'s AGENTS.md', () => {
  it('[host] an Ask launch passes the byte bound of the AGENTS.md written there', () => {
    start({ isAsk: true })
    expect(h.built[0].askProjectDocMaxBytes).toBe(askConductorProjectDocMaxBytes())
    killPty(SID)
  })

  it('[host] a Restart of an Ask tab (no question) still passes it', () => {
    start({ isAsk: true, askPrompt: undefined })
    expect(h.built[0].askProjectDocMaxBytes).toBe(askConductorProjectDocMaxBytes())
    killPty(SID)
  })

  it('[host] any other launch does not', () => {
    start()
    expect(h.built[0]).not.toHaveProperty('askProjectDocMaxBytes')
    killPty(SID)
  })
})

// 2.1.3-beta.42 (#853): Codex has no launch flag for Plan mode, so a Plan mode launch starts read-only and main types
// its /plan at the first ready prompt, here as on another machine (session-input/first-command.ts).
describe('a Plan mode launch here', () => {
  const PLAN = { codexOptions: { permissionsPreset: 'plan' } } as const

  it('[host] has /plan typed by main once the run is registered, at the first ready prompt, ahead of any opening question', async () => {
    start({ ...PLAN, isAsk: true, askPrompt: 'how do I add an account?' })
    expect(h.submits).toEqual([])
    await tick(20)
    expect(h.submits.map((x) => [x.sessionId, x.text])).toEqual([[SID, '/plan'], [SID, 'how do I add an account?']])
    expect(h.submits[0].readyWaitMs).toBe(FIRST_COMMAND_WAIT_MS)
    expect(h.events.filter((e) => e.startsWith('plan note'))).toEqual([])
    killPty(SID)
  })

  it('[host] any other choice types nothing of its own', async () => {
    start({ codexOptions: { permissionsPreset: 'read-only' } })
    await tick(20)
    expect(h.submits).toEqual([])
    killPty(SID)
  })

  it('[host] not sent while the tab is still that run: the tab is told why', async () => {
    h.submitAnswer = { delivered: false, reason: 'busy-timeout', why: 'starting' }
    start(PLAN)
    await tick(20)
    expect(h.events.filter((e) => e.startsWith('plan note'))).toEqual(['plan note starting'])
    killPty(SID)
  })

  it('[host] the run over before the answer: the tab is told nothing', async () => {
    let answer: (v: Record<string, unknown>) => void = () => {}
    h.submitAnswer = new Promise<Record<string, unknown>>((r) => { answer = r }) as unknown as Record<string, unknown>
    start(PLAN)
    await tick(20)
    killPty(SID)
    answer({ delivered: false, reason: 'busy-timeout' })
    await tick(20)
    expect(h.events.filter((e) => e.startsWith('plan note'))).toEqual([])
  })
})

describe('the opening question', () => {
  it('[host] goes to the builder; carried on argv, nothing is typed through the pane', async () => {
    h.carried = true
    start({ isAsk: true, askPrompt: 'how do I add an account?' })
    expect(h.built[0].askPrompt).toBe('how do I add an account?')
    await tick(20)
    expect(h.submits).toEqual([])
    expect(h.ptyWrites).toEqual([])
    killPty(SID)
  })

  it('[host] not carried on argv: typed through the pane\'s submit once the run is registered, never as a raw write', async () => {
    start({ isAsk: true, askPrompt: 'how do I add an account?' })
    expect(h.submits).toEqual([])
    await tick(20)
    expect(h.submits).toEqual([{ sessionId: SID, text: 'how do I add an account?', readyWaitMs: ASK_READY_WAIT_MS }])
    expect(h.ptyWrites.join('')).not.toContain('account')
    expect(h.sent).toEqual([])
    killPty(SID)
  })

  it('[host] characters Codex\'s prompt drops are removed first, and the dock told how many before anything is typed', async () => {
    start({ isAsk: true, askPrompt: `${EMOJI} how do I hide tips? ${EMOJI}` })
    await tick(20)
    expect(h.submits[0].text).toBe(' how do I hide tips? ')
    expect(h.sent[0].payload).toEqual({ sessionId: SID, kind: 'removed', count: 2, question: `${EMOJI} how do I hide tips? ${EMOJI}` })
    expect(h.events.indexOf('notice removed')).toBeLessThan(h.events.indexOf('submit'))
    killPty(SID)
  })

  it('[host] not sent: the dock is told why', async () => {
    h.submitAnswer = { delivered: false, reason: 'prompt-on-screen' }
    start({ isAsk: true, askPrompt: 'how do I add an account?' })
    await tick(20)
    expect(h.sent.map((n) => n.payload)).toEqual([{ sessionId: SID, kind: 'not-delivered', reason: 'prompt-on-screen', question: 'how do I add an account?' }])
    killPty(SID)
  })

  it('[host] a question of nothing but such characters: nothing typed, both lines raised', async () => {
    start({ isAsk: true, askPrompt: EMOJI + EMOJI })
    await tick(20)
    expect(h.submits).toEqual([])
    expect(h.sent.map((n) => n.payload)).toEqual([
      { sessionId: SID, kind: 'removed', count: 2, question: EMOJI + EMOJI },
      { sessionId: SID, kind: 'not-delivered', reason: 'refused-text', question: EMOJI + EMOJI },
    ])
    killPty(SID)
  })

  it('[host] a launch not made as Ask Conductor: an opening question is ignored, and logged by a fixed sentence only (ADR-009 round 1)', async () => {
    for (const carried of [true, false]) {
      h.carried = carried
      h.built = []
      h.infos = []
      start({ askPrompt: 'type this PLANTEDWORD please' })
      expect(h.built[0]).not.toHaveProperty('askPrompt')
      await tick(20)
      expect(h.submits).toEqual([])
      expect(h.ptyWrites.join('')).not.toContain('PLANTEDWORD')
      expect(h.infos).toContain(`[pty-manager] Codex ${SID}: an opening question on a launch that is not Ask Conductor's is ignored`)
      expect(h.infos.join('\n')).not.toContain('PLANTEDWORD')
      // Nor does a later hand-off reach it: it is not an Ask session.
      expect(await handOffAskQuestion(fakeWin, SID, 'and this')).toEqual({ delivered: false, reason: 'session-gone' })
      killPty(SID)
    }
  })

  // LOGS40 PR 3: "Start from this" (a new tab opened with the text main built from a conversation whose harness file is gone)
  // takes the question's route under its own flag. It is not an Ask session: no help folder scope.
  it('[host] a Start from this launch (startFrom): the text goes to the builder, and is typed through the pane as Ask\'s question is; no Ask scope', async () => {
    h.carried = true
    start({ startFrom: true, askPrompt: 'Continuing an earlier conversation.' })
    expect(h.built[0].askPrompt).toBe('Continuing an earlier conversation.')
    expect(h.built[0]).not.toHaveProperty('askProjectDocMaxBytes')
    expect(h.infos.join('\n')).not.toContain('is ignored')
    await tick(20)
    expect(h.submits).toEqual([])
    killPty(SID)
    h.carried = false
    h.built = []
    start({ startFrom: true, askPrompt: 'Continuing an earlier conversation.' })
    await tick(20)
    expect(h.submits).toEqual([{ sessionId: SID, text: 'Continuing an earlier conversation.', readyWaitMs: ASK_READY_WAIT_MS }])
    expect(h.ptyWrites.join('')).not.toContain('Continuing')
    expect(await handOffAskQuestion(fakeWin, SID, 'and this')).toEqual({ delivered: false, reason: 'session-gone' })
    killPty(SID)
  })

  it('[host] startFrom false is not a Start from this: the text is ignored, with the fixed sentence', () => {
    start({ startFrom: false, askPrompt: 'type this PLANTEDWORD please' })
    expect(h.built[0]).not.toHaveProperty('askPrompt')
    expect(h.infos).toContain(`[pty-manager] Codex ${SID}: an opening question on a launch that is not Ask Conductor's is ignored`)
    killPty(SID)
  })

  it('[host] Claude Code the same: an opening question reaches its builder only on an Ask launch, else a fixed sentence (review R-3)', () => {
    try {
      spawnPty(fakeWin, SID, { cwd: os.tmpdir(), cols: 100, rows: 30, askPrompt: 'type this PLANTEDWORD please' })
      expect(h.built[0].askPrompt).toBeUndefined()
      expect(h.infos).toContain(`[pty-manager] Claude ${SID}: an opening question on a launch that is not Ask Conductor's is ignored`)
      expect(h.infos.join('\n')).not.toContain('PLANTEDWORD')
      spawnPty(fakeWin, SID, { cwd: os.tmpdir(), cols: 100, rows: 30, isAsk: true, askPrompt: 'how do I add an account?' })
      expect(h.built[1].askPrompt).toBe('how do I add an account?')
    } finally {
      // A Claude launch writes its launch line a moment later: none may reach the next case.
      killPty(SID)
    }
  })

  // LOGS40 PR 3 (the BLOCKER of its UX review): a Start from this tab on a Claude Code config opened empty, because this branch
  // kept the opening text for an Ask launch only. It keeps it for a Start from this launch too, and for no other.
  it('[host] Claude Code: a Start from this launch (startFrom) takes the opening text to its builder as an Ask launch does, and a plain launch keeps none', () => {
    const text = 'Continuing an earlier conversation.'
    try {
      spawnPty(fakeWin, SID, { cwd: os.tmpdir(), cols: 100, rows: 30, startFrom: true, askPrompt: text })
      expect(h.built[0].askPrompt).toBe(text)
      expect(h.infos.join('\n')).not.toContain('is ignored')
      killPty(SID)
      spawnPty(fakeWin, SID, { cwd: os.tmpdir(), cols: 100, rows: 30, startFrom: false, askPrompt: 'type this PLANTEDWORD please' })
      expect(h.built[1].askPrompt).toBeUndefined()
      expect(h.infos).toContain(`[pty-manager] Claude ${SID}: an opening question on a launch that is not Ask Conductor's is ignored`)
      expect(h.infos.join('\n')).not.toContain('PLANTEDWORD')
      killPty(SID)
      spawnPty(fakeWin, SID, { cwd: os.tmpdir(), cols: 100, rows: 30 })
      expect(h.built[2].askPrompt).toBeUndefined()
    } finally {
      killPty(SID)
    }
  })

  it('[host] the logs name the question by its length only', async () => {
    const q = 'my project is called ORCHIDWORD'
    start({ isAsk: true, askPrompt: q })
    await tick(20)
    expect(h.infos.join('\n')).not.toContain('ORCHIDWORD')
    expect(h.infos.some((l) => l.includes(`a question of ${q.length} characters`))).toBe(true)
    killPty(SID)
  })
})

describe('a question for the live Ask tab', () => {
  it('[host] a running Codex Ask session: typed through the pane, characters dropped told first', async () => {
    start({ isAsk: true })
    await tick(5)
    expect(await handOffAskQuestion(fakeWin, SID, `and then? ${EMOJI}`)).toEqual({ delivered: true })
    expect(h.submits).toEqual([{ sessionId: SID, text: 'and then? ', readyWaitMs: ASK_READY_WAIT_MS }])
    expect(h.sent[0].payload).toEqual({ sessionId: SID, kind: 'removed', count: 1, question: `and then? ${EMOJI}` })
    expect(h.ptyWrites).toEqual([])
    killPty(SID)
  })

  it('[host] a Codex session that is not Ask\'s takes none', async () => {
    start()
    await tick(5)
    expect(await handOffAskQuestion(fakeWin, SID, 'type this')).toEqual({ delivered: false, reason: 'session-gone' })
    expect(h.submits).toEqual([])
    killPty(SID)
  })

  it('[host] a session that is not running, or has ended, takes none', async () => {
    expect(await handOffAskQuestion(fakeWin, 'none0000none0000none0000', 'type this')).toEqual({ delivered: false, reason: 'session-gone' })
    start({ isAsk: true })
    killPty(SID)
    expect(await handOffAskQuestion(fakeWin, SID, 'type this')).toEqual({ delivered: false, reason: 'session-gone' })
    expect(h.submits).toEqual([])
  })
})

describe('the prompt-safe text (question 6, default A)', () => {
  it('[host] removes every character outside the BMP and any lone surrogate, and counts them', () => {
    expect(codexPromptKeeps(`a${EMOJI}b`)).toEqual({ text: 'ab', removed: 1 })
    expect(codexPromptKeeps('caf\u00e9 \u2014 \u4e2d\u6587 \u00b7')).toEqual({ text: 'caf\u00e9 \u2014 \u4e2d\u6587 \u00b7', removed: 0 })
    expect(codexPromptKeeps(`x${String.fromCodePoint(0x1d400)}y${String.fromCharCode(0xd800)}z${String.fromCharCode(0xdc00)}`)).toEqual({ text: 'xyz', removed: 3 })
  })
})

describe('end to end with the real pane: never typed into Codex\'s trust prompt', () => {
  const P = '\u203a'
  const DOT = '\u00b7'
  const CLEAR = '\x1b[2J\x1b[H'
  const DIM = (s: string): string => `\x1b[2m${s}\x1b[22m`
  const FOOTER = `  gpt-5.5 medium ${DOT} C:\\dev\\demo`
  const draw = (rows: string[]): string => CLEAR + rows.join('\r\n')
  const TRUST = draw(['  Tip: New Build faster with Codex.', '', '  Do you trust the contents of this directory?', `${P} 1. Yes, continue`, '  Press enter to continue'])
  const composer = (text: string): string => draw(['  Tip: New Build faster with Codex.', '', text ? `${P} ${text}` : `${P} ${DIM('Ask Codex to do anything')}`, '', FOOTER])

  const QUESTION = 'how do I add an account?'
  const PASTE_FROM = '\x1b[200~'
  const PASTE_TO = '\x1b[201~'
  const DELETE_KEY = '\x1b[3~'
  // #880: a text that may go into a turn is typed as into one at a ready prompt
  // on every system. Each case states its system (read as the session's screen
  // opens), whatever system runs the test.
  const writes = ['/', `\x7f${PASTE_FROM}${QUESTION}${PASTE_TO}`, `${DELETE_KEY}\r`]
  it.each(['linux', 'darwin'] as const)('[host] the question waits through the trust prompt and is typed at the ready composer, with the turn\'s care (%s)', async (system) => {
    h.provider = {
      ...fakeProvider(),
      runScreen: { open: screen.openCodexScreen, feed: screen.feedCodexScreen, resize: screen.resizeCodexScreen, close: screen.closeCodexScreen, has: screen.hasCodexScreen, submit: screen.submitCodexText },
    }
    let typed = ''
    let trusted = false
    const emit = (d: string): void => { for (const cb of h.onData) cb(d) }
    // A "/" command's popup stands in the footer's place.
    const popup = (): string => draw(['  Tip: New Build faster with Codex.', '', `${P} /`, '  /model        choose what model and reasoning effort to use', '  /permissions  choose what Codex is allowed to do'])
    const shown = (): string => (typed === '/' ? popup() : composer(typed))
    /** One write as Codex takes it: Backspace, a paste, Delete and Enter, or plain text. */
    const take = (data: string): void => {
      let d = data
      if (d.startsWith(DELETE_KEY)) d = d.slice(DELETE_KEY.length)
      if (d === '\r') { typed = ''; return }
      if (d.startsWith('\x7f')) { typed = typed.slice(0, -1); d = d.slice(1) }
      typed += d.startsWith(PASTE_FROM) ? d.slice(PASTE_FROM.length, -PASTE_TO.length) : d
    }
    h.onPtyWrite = (d) => {
      if (!trusted) return
      take(d)
      setTimeout(() => emit(shown()), 20)
    }
    const real = Object.getOwnPropertyDescriptor(process, 'platform')!
    Object.defineProperty(process, 'platform', { value: system, configurable: true })
    try { start({ isAsk: true, askPrompt: QUESTION }) } finally { Object.defineProperty(process, 'platform', real) }
    emit(TRUST)
    await tick(900)
    expect(h.ptyWrites).toEqual([])
    trusted = true
    emit(composer(''))
    for (let i = 0; i < 60 && h.ptyWrites.length < writes.length; i++) await tick(100)
    await tick(400)
    expect(h.ptyWrites).toEqual(writes)
    killPty(SID)
  }, 20_000)
})
