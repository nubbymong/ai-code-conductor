// The end of a run walks the release table (plan S2.5.1).
//
// pty-manager.ts's endRun walks every row of src/main/sessions/release-table.ts once, in
// the table's order, whatever the why: a close, a Restart, a kill with no reason (a
// spawn's own kill of the process it replaces), the help folder's ending (`folder`) and
// the sweeps (`quit`: killAllPty, a quit's forced kill). The session's end walks the
// cleanup rows again, once, in order: no dedupe. `folder` and `quit` do exactly what a
// kill with no reason does; the sweeps then remove the three per-session files.
//
// The real spawnPty, killPty, killAllPty, gracefulExitPty and endAgentRunsInFolder, with
// the Claude Code package as the app ships it and a stand-in session (the mock stack of
// pty-quit-removes-session-files.test.ts). The release table is the real one; each row
// it is handed is recorded by name as it runs. node-pty records, nothing is started.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

interface StandInPty { kills: number; exits: Array<(e: { exitCode: number }) => void> }
const h = vi.hoisted(() => ({
  root: '',
  ptys: [] as StandInPty[],
  /** Each row as it ran: `<walk> <why> <row> <session>`. */
  rows: [] as string[],
  /** The Watchdog's stops and the Services count's calls, by session. */
  calls: [] as string[],
  sent: [] as string[],
  otherChildren: [] as string[],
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
    const rec: StandInPty = { kills: 0, exits: [] }
    h.ptys.push(rec)
    return { pid: 4848, cols: 80, rows: 24, process: file,
      onData: () => ({ dispose() {} }),
      onExit: (cb: (e: { exitCode: number }) => void) => { rec.exits.push(cb); return { dispose() {} } },
      write() {}, resize() {}, kill() { rec.kills++ }, pause() {}, resume() {}, clear() {} }
  },
}))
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
// The real table and walks; every row handed to a walk is recorded as it runs.
vi.mock('../../../src/main/sessions/release-table', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/sessions/release-table')>()
  const tap = <T extends object>(calls: T, walk: string, why: string, id: string): T =>
    Object.fromEntries(Object.entries(calls).map(([row, fn]) => [row, (x: unknown) => { h.rows.push(`${walk} ${why} ${row} ${id}`); return (fn as (y: unknown) => unknown)(x) }])) as T
  return {
    ...real,
    walkRunEnd: ((rows, cleanup, end) => real.walkRunEnd(tap(rows, 'end', String((end as { why?: unknown }).why), end.id), tap(cleanup, 'end', String((end as { why?: unknown }).why), end.id), end)) as typeof real.walkRunEnd,
    walkCleanup: ((cleanup, id) => real.walkCleanup(tap(cleanup, 'cleanup', '-', id), id)) as typeof real.walkCleanup,
    // S2.5.2: the session's end walks its own rows with the cleanup block between them (recorded as the cleanup walk).
    walkSessionEnd: ((rows, cleanup, end) => real.walkSessionEnd(rows, tap(cleanup, 'cleanup', '-', end.id), end)) as typeof real.walkSessionEnd,
  }
})
vi.mock('../../../src/main/watchdog/watchdog-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/watchdog/watchdog-manager')>()),
  getWatchdogManager: () => ({ startWatchdog() {}, stopWatchdog: (id: string) => { h.calls.push(`stopWatchdog ${id}`) }, feedData() {}, noteRedrawTrigger() {}, noteResize() {} }),
}))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({
  getPtyIntegrityMonitor: () => new Proxy({}, { get: (_t, k) => (k === 'then' ? undefined : (id: unknown) => { if (k === 'resetSession' || k === 'endSession') h.calls.push(`${String(k)} ${String(id)}`) }) }),
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {}, logDebug: () => {} }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.root, getDataDirectory: () => h.root, registerSetupHandlers: () => {}, writeCliSetupPty: () => {} }))
vi.mock('../../../src/main/logging/logging-service', () => ({ getLogSupervisor: () => null, getTranscriptBinder: () => null }))
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../src/main/conductor-mcp-server')>()), getConductorMcpPort: () => 0 }))
vi.mock('../../../src/main/claude-cli-version', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/claude-cli-version')>()),
  ensureClaudeCliVersion: () => {},
  probeClaudeCliVersion: async () => null,
}))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/canvas/canvas-plugin', () => ({ ensureCanvasPlugin: () => null }))
vi.mock('../../../src/main/hooks', () => ({ getGateway: () => null, isExactBindSourceActive: () => true }))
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
    removeLocalSessionSettings: (sid: string) => remove(file(`settings-${sid}.json`)),
    removeLocalSessionMcpConfig: (sid: string) => remove(file(`mcp-${sid}.json`)),
    removeLocalSessionStatusUrl: (sid: string) => remove(file(`ccc-status-${sid}.url`)),
  }
})
vi.mock('../../../src/main/claude-account-identity', () => ({
  captureClaudeAccount: () => {}, clearClaudeAccount: () => {}, getAccountIdentity: () => null, pushAccountIdentity: () => {}, startWatchingAccountIdentity: () => {}, stopWatchingAccountIdentity: () => {}, getWatchedProfileId: () => null,
}))
vi.mock('../../../src/main/session-registry', () => ({ updateSessionMeta: () => {}, clearSessionMeta: () => {}, markPtySessionAlive: () => {}, markPtySessionGone: () => {}, isPtySessionLive: () => true }))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: () => ({}),
  readConfigChecked: () => ({ value: {}, outcome: 'ok' }),
  getConfigDir: () => h.root,
}))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  getPrimaryProfileId: () => null,
  setupProfileLinks: () => {}, syncPrimaryCredentialsWithGlobal: () => {}, backupProfileHomeToCanonical: () => {},
  checkProfileCredentialFolders: () => Promise.resolve(),
  withProfileHome: (env: Record<string, string>) => ({ ...env }),
}))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => null }))

const { spawnPty, killPty, killAllPty, gracefulExitPty, endAgentRunsInFolder, isSessionWritable, isSessionLiveOrStarting } = await import('../../../src/main/pty-manager')
const { RELEASE_ROWS } = await import('../../../src/main/sessions/release-table')
const { restartPending } = await import('../../../src/main/sessions/session-directory')
const { registerProviderPackage, _resetProviderRegistryForTest } = await import('../../../src/main/providers/core')
const { createClaudePackage } = await import('../../../src/main/providers/claude')
const { PROVIDER_IDS, DEFAULT_PROVIDER_ID } = await import('../../../src/shared/providers')
/** The second provider's id, capitalised (this file names no provider by its word: the WP1 gate). */
const SECOND_W = ((id: string): string => id.charAt(0).toUpperCase() + id.slice(1))(PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!)

/** A run's end walks the table's first four blocks (S2.5.2's process-gone, session-end and tab-close rows are walked by their own points).
 *  A held row (S2.9) is handed no call: its walk lets go of what a tab holds under it (hold.test.ts), so it is not recorded here. */
const RUN_END_BLOCKS: readonly string[] = ['kill-head', 'kill', 'cleanup', 'kill-tail']
const called = RELEASE_ROWS.filter((r) => !('held' in r && r.held))
const ALL = called.filter((r) => RUN_END_BLOCKS.includes(r.block)).map((r) => r.row as string)
const CLEANUP = called.filter((r) => r.block === 'cleanup').map((r) => r.row as string)
const win = { webContents: { send: (ch: string) => { h.sent.push(ch) } }, isDestroyed: () => false } as never
const ids: string[] = []
let project = ''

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

/** Start a local Claude Code tab in the project folder; its stand-in process. */
function launch(sid: string): StandInPty {
  if (!ids.includes(sid)) ids.push(sid)
  spawnPty(win, sid, { cwd: project })
  vi.advanceTimersByTime(1000)
  return h.ptys[h.ptys.length - 1]
}
const filesOf = (sid: string): string[] => [`ccc-status-${sid}.url`, `mcp-${sid}.json`, `settings-${sid}.json`]
function filesHeld(sid: string): string[] {
  const dir = path.join(h.root, 'home', '.claude')
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => filesOf(sid).includes(f)).sort() : []
}
/** The rows one walk ran for one session since `from`, in order: `<why> <row>`. */
const walked = (from: number, walk: 'end' | 'cleanup', sid: string): string[] =>
  h.rows.slice(from).filter((r) => r.startsWith(`${walk} `) && r.endsWith(` ${sid}`)).map((r) => r.split(' ').slice(1, 3).join(' '))
const each = (why: string, rows: string[]): string[] => rows.map((row) => `${why} ${row}`)
/** What a run's end left, apart from the rows. */
function outcome(sid: string, proc: StandInPty, from: number): Record<string, unknown> {
  return {
    kills: proc.kills, writable: isSessionWritable(sid), liveOrStarting: isSessionLiveOrStarting(sid), restartMark: restartPending(sid),
    calls: h.calls.slice(from).filter((c) => c.endsWith(` ${sid}`)).map((c) => c.split(' ')[0]),
    exitSent: h.sent.includes(`pty:exit:${sid}`),
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'end-run-rows-')))
  project = path.join(h.root, 'project')
  fs.mkdirSync(project, { recursive: true })
  h.ptys.length = 0
  h.rows.length = 0
  h.calls.length = 0
  h.sent.length = 0
  h.otherChildren.length = 0
  registerClaude()
})
afterEach(() => {
  for (const id of ids.splice(0)) { try { killPty(id, { reason: 'close' }) } catch { /* not started */ } }
  _resetProviderRegistryForTest()
  vi.clearAllTimers()
  vi.useRealTimers()
  // TEST CLEANUP GUARD: only this test's own folder under the temp folder.
  if (path.basename(h.root).startsWith('end-run-rows-') && path.dirname(h.root) === fs.realpathSync.native(os.tmpdir())) {
    fs.rmSync(h.root, { recursive: true, force: true })
  }
  expect(h.otherChildren).toEqual([])
})

describe('endRun: every row of the table, once, in its order, for each why', () => {
  it('a close, a Restart and a kill with no reason', () => {
    for (const [sid, reason, why] of [['rows-close', 'close', 'close'], ['rows-restart', 'restart', 'restart'], ['rows-none', undefined, 'replaced']] as const) {
      launch(sid)
      const from = h.rows.length
      killPty(sid, reason ? { reason } : {})
      expect(walked(from, 'end', sid), why).toEqual(each(why, ALL))
      expect(walked(from, 'cleanup', sid), `${why}: no other walk`).toEqual([])
    }
  })

  it('a spawn\'s own kill of the process it replaces (`replaced`)', () => {
    launch('rows-respawn')
    const from = h.rows.length
    launch('rows-respawn')
    expect(walked(from, 'end', 'rows-respawn')).toEqual(each('replaced', ALL))
  })

  it('the help folder\'s ending (`folder`)', async () => {
    const proc = launch('rows-folder')
    const from = h.rows.length
    const ending = endAgentRunsInFolder(project, 5_000)
    expect(walked(from, 'end', 'rows-folder')).toEqual(each('folder', ALL))
    for (const cb of proc.exits.slice()) cb({ exitCode: 0 })
    expect(await ending).toBe(true)
  })

  it('the sweeps (`quit`): killAllPty, for every tab, and a quit\'s forced kill', async () => {
    launch('rows-quit-a')
    launch('rows-quit-b')
    let from = h.rows.length
    killAllPty()
    for (const sid of ['rows-quit-a', 'rows-quit-b']) expect(walked(from, 'end', sid), sid).toEqual(each('quit', ALL))
    launch('rows-forced')
    from = h.rows.length
    const quit = gracefulExitPty('rows-forced', 5000)
    vi.advanceTimersByTime(5000)
    await quit
    expect(walked(from, 'end', 'rows-forced')).toEqual(each('quit', ALL))
  })
})

describe('the session\'s end walks the cleanup rows again, once, in order (no dedupe)', () => {
  it('a close, then its exit: the whole table at the kill, then the cleanup rows at the end', () => {
    const proc = launch('rows-close-exit')
    const from = h.rows.length
    killPty('rows-close-exit', { reason: 'close' })
    for (const cb of proc.exits.slice()) cb({ exitCode: 0 })
    expect(walked(from, 'end', 'rows-close-exit')).toEqual(each('close', ALL))
    expect(walked(from, 'cleanup', 'rows-close-exit')).toEqual(each('-', CLEANUP))
    const order = h.rows.slice(from).filter((r) => r.endsWith(' rows-close-exit'))
    expect(order.findIndex((r) => r.startsWith('cleanup ')), 'the end\'s walk comes after the kill\'s').toBe(ALL.length)
  })

  it('a natural exit: the cleanup rows once, and no row of the kill', () => {
    const proc = launch('rows-exit')
    const from = h.rows.length
    for (const cb of proc.exits.slice()) cb({ exitCode: 0 })
    expect(walked(from, 'end', 'rows-exit')).toEqual([])
    expect(walked(from, 'cleanup', 'rows-exit')).toEqual(each('-', CLEANUP))
    expect(h.sent).toContain('pty:exit:rows-exit')
  })
})

describe('`folder` and `quit` do what a kill with no reason does', () => {
  /** A kill with no reason, for comparison. */
  function noReason(sid: string): Record<string, unknown> {
    const proc = launch(sid)
    const from = h.calls.length
    killPty(sid)
    return outcome(sid, proc, from)
  }

  it('killAllPty: the same, then the tab\'s three files go', () => {
    const base = noReason('same-none')
    expect(base).toEqual({ kills: 1, writable: false, liveOrStarting: false, restartMark: false, calls: ['resetSession', 'stopWatchdog'], exitSent: false })
    expect(filesHeld('same-none'), 'a kill with no reason leaves the files to the session\'s end').toEqual(filesOf('same-none').sort())
    killPty('same-none', { reason: 'close' })
    const proc = launch('same-quit')
    const from = h.calls.length
    killAllPty()
    expect(outcome('same-quit', proc, from)).toEqual(base)
    expect(filesHeld('same-quit')).toEqual([])
  })

  it('a quit\'s forced kill: the same, then the tab\'s three files go', async () => {
    const base = noReason('same-none-2')
    const proc = launch('same-forced')
    const from = h.calls.length
    const quit = gracefulExitPty('same-forced', 5000)
    vi.advanceTimersByTime(5000)
    await quit
    expect(outcome('same-forced', proc, from)).toEqual(base)
    expect(filesHeld('same-forced')).toEqual([])
  })

  it('the help folder\'s ending: the same, and the files stay for the session\'s end', async () => {
    const base = noReason('same-none-3')
    const proc = launch('same-folder')
    const from = h.calls.length
    const ending = endAgentRunsInFolder(project, 5_000)
    expect(outcome('same-folder', proc, from)).toEqual(base)
    expect(filesHeld('same-folder')).toEqual(filesOf('same-folder').sort())
    // The comparison's own run was killed in the same folder and is waited for too: both end.
    for (const p of h.ptys) for (const cb of p.exits.slice()) cb({ exitCode: 0 })
    expect(await ending).toBe(true)
  })
})

describe('pty-manager.ts: the rows are the only teardown of their kind', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'src', 'main', 'pty-manager.ts'), 'utf8').replace(/\r\n/g, '\n')
  const rowsOf = (name: string): string => {
    const at = src.indexOf(`\nconst ${name}: `)
    expect(at, name).toBeGreaterThan(0)
    return src.slice(at, src.indexOf('\n}\n', at))
  }

  it('the old teardown functions are gone', () => {
    expect(src).not.toMatch(/\bcleanupSessionResources\b/)
    expect(src).not.toMatch(/\bendLiveRun\b/)
  })

  /** One row's text: from its key line to the next row's key line (a row's own comments in, the full-line comments out). */
  const rowText = (record: string, row: string): string => {
    const text = rowsOf(record)
    const keys = [...text.matchAll(/^ {2}(\w+): /gm)]
    const at = keys.findIndex((k) => k[1] === row)
    expect(at, `${row} in ${record}`).toBeGreaterThanOrEqual(0)
    const slice = text.slice(keys[at].index, keys[at + 1]?.index ?? text.length)
    return slice.split('\n').filter((line) => !line.trim().startsWith('//')).join('\n')
  }

  it('each cleanup release is made once in the file, in the row that is named for it: no caller does that work of its own', () => {
    const calls: Array<[row: string, call: string]> = [
      ['launchProvider', 'unbindLaunchProvider('], ['sentinelBuffers', 'clearAllSshLineBuffers('], ['nonce', 'sshNonceBySession.delete('],
      ['statusFile', 'cleanupStatusFile('],
      ['telemetry', 'unbindLaunchTelemetry('], ['registrations', 'unbindLaunchRegistrations('], ['watchdog', 'stopWatchdog('],
      // S2.7.4: the hold is the run's, taken out of it by the row (session-directory.ts takeProfileHold).
      ['profileHold', 'takeProfileHold('],
    ]
    for (const [row, call] of calls) {
      expect(src.split(call).length - 1, `${call} in the file`).toBe(1)
      expect(rowText('CLEANUP_ROWS', row).includes(call), `${call} in the ${row} row`).toBe(true)
    }
  })

  it('S2.9: a held row\'s release is never called here: its feature registers it where it takes the thing (release-table.ts hold)', () => {
    const held: Array<[row: string, call: string]> = [['pastes', 'cancelPastes('], ['backgroundContext', 'forgetSession('], ['idleMarks', `clear${SECOND_W}IdleAttention(`], ['effort', 'forgetSessionEffort(']]
    for (const [row, call] of held) {
      expect(RELEASE_ROWS.find((r) => r.row === row), `${row} is held`).toMatchObject({ held: true })
      expect(src.split(call).length - 1, `${call} in pty-manager.ts`).toBe(0)
    }
  })

  it('the kill tail\'s releases are made in the rows named for them only', () => {
    const calls: Array<[row: string, call: string]> = [
      ['sshTargets', 'sshTargetBySession.delete('], ['sshTargets', 'sshSetupTargetBySession.delete('], ['endMark', 'endDispatchedBySession.delete('],
    ]
    for (const [row, call] of calls) {
      expect(src.split(call).length - 1, `${call} in the file`).toBe(1)
      expect(rowText('RUN_END_ROWS', row).includes(call), `${call} in the ${row} row`).toBe(true)
    }
  })
})
