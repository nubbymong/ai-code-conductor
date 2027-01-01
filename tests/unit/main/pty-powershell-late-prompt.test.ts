// Beta.36 lane SNAPD1: a local Claude Code tab that starts through Windows
// PowerShell, with a PowerShell whose prompt comes late. The Snap e2e's D1
// went red three times in 27 runs because the first PowerShell on a freshly
// provisioned runner took 24 s or more to show its prompt (CI runs 48847597876,
// 48849160117 and 48943198704). The diagnosis rests on one property of the
// launch: the app types the launch line ONCE, 300 ms after the shell's spawn
// (pty-manager.ts, the `setTimeout(..., 300)` after claudeShellLine), and
// PowerShell runs that line when its prompt arrives, however late. A late
// shell is late, not lost. Nothing retypes the line, nothing ends the shell
// for being silent, and the output that arrives at last is routed to the tab.
//
// This test pins that property through the real spawnPty on the Windows
// PowerShell route (an npm claude.cmd, so the start goes through PowerShell
// whatever the profile says), with a node-pty that prints nothing for 60 s
// under fake timers. If a later change added a retry or a kill for a silent
// shell, the e2e would not fail on D1's wait any more but would type the line
// twice into a shell that has not shown a prompt yet, or end the tab that was
// about to start: this fails first.
//
// Windows only (the PowerShell route is). Mutations to prove it can fail: type
// the launch line a second time while the shell is still silent; end the shell
// when it has been silent for 30 s; stop routing the shell's late output.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const POWERSHELL = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
const h = vi.hoisted(() => ({
  spawns: [] as Array<{ file: string; args: string | string[]; opts: { cwd: string; env: Record<string, string> } }>,
  writes: [] as string[], kills: 0, logs: [] as string[], lines: [] as string[],
  dataCallbacks: [] as Array<(data: string) => void>,
  exitCallbacks: [] as Array<(e: { exitCode: number }) => void>,
  sent: [] as Array<{ channel: string; data: unknown }>,
  files: { settings: '', mcp: '', plugin: '' }, res: '', bin: '',
}))

vi.mock('node-pty', () => ({
  // A shell that never prints: onData and onExit only keep their callbacks, and the test calls them when it chooses.
  spawn: (file: string, args: string | string[], opts: { cwd: string; env: Record<string, string> }) => {
    h.spawns.push({ file, args, opts })
    return {
      pid: 7605, process: 'x',
      onData: (cb: (data: string) => void) => { h.dataCallbacks.push(cb); return { dispose: () => {} } },
      onExit: (cb: (e: { exitCode: number }) => void) => { h.exitCallbacks.push(cb); return { dispose: () => {} } },
      write: (d: string) => { h.writes.push(String(d)) }, resize: () => {}, kill: () => { h.kills++ },
    }
  },
}))
vi.mock('electron', () => ({
  app: { getPath: () => '/mock/userData', getAppPath: () => process.cwd(), getVersion: () => '0.0.0-test', on: () => {}, quit: () => {} },
  ipcMain: { handle: () => {}, on: () => {} },
  BrowserWindow: class {},
  nativeTheme: { shouldUseDarkColors: false },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
}))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.res, getDataDirectory: () => os.tmpdir(), registerSetupHandlers: () => {} }))
vi.mock('../../../src/main/debug-logger', () => {
  const sink = (...a: unknown[]) => { h.logs.push(a.map(String).join(' ')) }
  return { logInfo: sink, logWarn: sink, logError: sink }
})
vi.mock('../../../src/main/providers/claude/launch-command', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/main/providers/claude/launch-command')>()
  return {
    ...actual,
    resolveResumeLaunch: () => null,
    buildClaudeLaunchCommand: (o: Parameters<typeof actual.buildClaudeLaunchCommand>[0]) => {
      const line = actual.buildClaudeLaunchCommand(o)
      h.lines.push(line)
      return line
    },
  }
})
vi.mock('../../../src/main/logging/logging-service', () => ({ getLogSupervisor: () => null, getTranscriptBinder: () => null }))
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../src/main/conductor-mcp-server')>()), getConductorMcpPort: () => 0 }))
vi.mock('../../../src/main/providers', async () => (await import('../../helpers/provider-package-parts')).withProviderPackageParts(await (() => ({
  providerCapability: () => ({ enabled: true }),
  getProvider: () => ({
    resolveBinary: () => ({ cmd: h.bin, source: 'system' }),
    // What buildClaudeLocalSpawn hands a Windows Claude session: the shell, and the session's environment.
    buildSpawnCommand: () => ({ cmd: POWERSHELL, args: [], env: { Path: 'C:\\Windows\\System32;C:\\Windows', SystemRoot: 'C:\\Windows', CLAUDE_MULTI_SESSION_ID: 'from-the-app', NoDefaultCurrentDirectoryInExePath: '1' } }),
    ingestSessionTelemetry: () => ({ stop: () => {} }),
  }),
}))()))
await (await import('../../helpers/provider-package-parts')).loadProviderPackageParts()
vi.mock('../../../src/main/providers/claude/spawn', () => ({ resolveClaudeBinary: () => ({ cmd: h.bin, source: 'system' }), resolveHostColorScheme: () => 'dark' }))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/canvas/canvas-plugin', () => ({ ensureCanvasPlugin: () => h.files.plugin }))
vi.mock('../../../src/main/hooks', () => ({ getGateway: () => null, isExactBindSourceActive: () => true }))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => {} }))
vi.mock('../../../src/main/hooks/per-session-settings', () => ({
  writeLocalSessionSettings: () => h.files.settings, sessionLaunchedWithoutAppStatusLine: () => true, removeLocalSessionSettings: () => {},
  writeLocalSessionMcpConfig: () => h.files.mcp, removeLocalSessionMcpConfig: () => {}, removeLocalSessionStatusUrl: () => {},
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
const { _configureLoginEnvForTest } = await import('../../../src/main/login-env')
const { CLAUDE_NOT_NATIVE } = await import('../../../src/main/providers/claude/direct-launch')
const { ptyDataChannel } = await import('../../../src/shared/ipc-channels')

const fakeWin = { isDestroyed: () => false, webContents: { send: (channel: string, data: unknown) => { h.sent.push({ channel, data }) } } } as unknown as Parameters<typeof spawnPty>[0]

let tmp = ''
let folder = ''
let seq = 0
let SID = ''

beforeEach(() => {
  SID = `lateprompt${String(++seq).padStart(15, '0')}`
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-late-prompt-')))
  folder = path.join(tmp, 'proj')
  fs.mkdirSync(folder)
  h.files.settings = path.join(tmp, 'settings-x.json')
  h.files.mcp = path.join(tmp, 'mcp-x.json')
  h.files.plugin = path.join(tmp, 'plugin')
  h.res = path.join(tmp, 'res')
  fs.writeFileSync(h.files.settings, '{}')
  fs.writeFileSync(h.files.mcp, '{}')
  fs.mkdirSync(h.files.plugin)
  fs.mkdirSync(path.join(h.res, 'scripts'), { recursive: true })
  // An npm install: the start goes through PowerShell whatever the profile says.
  h.bin = path.join(tmp, 'npm', 'claude.cmd')
  h.spawns = []
  h.writes = []
  h.kills = 0
  h.logs = []
  h.lines = []
  h.dataCallbacks = []
  h.exitCallbacks = []
  h.sent = []
  _configureLoginEnvForTest(null)
})
afterEach(() => {
  vi.useRealTimers()
  try { killPty(SID) } catch { /* not started */ }
  _configureLoginEnvForTest(null)
  // TEST CLEANUP GUARD: only this test's own folder under the temp folder.
  if (path.basename(tmp).startsWith('ccc-late-prompt-') && path.dirname(tmp) === fs.realpathSync.native(os.tmpdir())) {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

describe.skipIf(process.platform !== 'win32')('a Claude Code tab on Windows PowerShell whose prompt comes late, through spawnPty', () => {
  it('a shell silent for 60 s: the launch line typed once at 300 ms, never again, the shell never ended, and its output at 60 s still reaches the tab', async () => {
    vi.useFakeTimers()
    spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: folder })
    // The route under test: PowerShell itself (an npm claude.cmd), the line typed into it.
    expect(h.spawns).toHaveLength(1)
    expect(h.spawns[0].file).toBe(POWERSHELL)
    expect(h.logs).toContain(`[pty-manager] Claude ${SID} starts through PowerShell: ${CLAUDE_NOT_NATIVE}`)
    expect(h.lines).toHaveLength(1)
    const line = `${h.lines[0]}\r`
    // Just short of 300 ms nothing is typed: the shell is given its start.
    await vi.advanceTimersByTimeAsync(299)
    expect(h.writes).toEqual([])
    // At 300 ms the line goes, with its Enter, in one write.
    await vi.advanceTimersByTimeAsync(1)
    expect(h.writes).toEqual([line])
    // The shell prints nothing for the rest of the minute: no second write, no kill, no new process, no second line built.
    await vi.advanceTimersByTimeAsync(59_700)
    expect(h.writes).toEqual([line])
    expect(h.kills).toBe(0)
    expect(h.spawns).toHaveLength(1)
    expect(h.lines).toHaveLength(1)
    expect(h.sent).toEqual([])
    // Its banner and prompt arrive at 60 s, and reach the tab on the session's own channel, whole and in order.
    expect(h.dataCallbacks.length).toBeGreaterThan(0)
    const banner = 'Windows PowerShell\r\nCopyright (C) Microsoft Corporation. All rights reserved.\r\n\r\nPS C:\\work> '
    for (const cb of h.dataCallbacks) cb(banner)
    expect(h.sent.length).toBeGreaterThan(0)
    expect(h.sent.every((s) => s.channel === ptyDataChannel(SID) && s.data === banner)).toBe(true)
    // Still one write and no kill: the late prompt is what runs the line, not a second try.
    await vi.advanceTimersByTimeAsync(5_000)
    expect(h.writes).toEqual([line])
    expect(h.kills).toBe(0)
  })
})
