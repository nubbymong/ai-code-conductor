// beta.32 lane L3: a local Claude Code tab on Windows, through
// the real spawnPty. A native claude.exe with the profile's reading in hand
// starts directly: node-pty is handed claude.exe itself, one exact command
// line that reads back to the app's own options (and the agent templates as
// one argument), the session folder (a space, an accent, an apostrophe and
// brackets) as its folder, and the environment with the profile's difference
// applied, the app's own names winning; nothing is typed into it, and the
// agent templates' variable is not set. The Start in PowerShell switch, no
// reading in hand, and an npm install keep today's start: PowerShell, then
// the line buildClaudeLaunchCommand built, typed 300 ms later. One log line
// says which way, and no line in any sink carries a profile value. A refusal
// before anything started starts nothing and takes back what the launch set
// up for it (its gateway token, its per-session files). node-pty records; no
// process starts.
// Windows only (the direct start is). Mutations to prove this can fail: start
// directly whatever the switch says; set the templates' variable on a direct
// start; drop the profile's difference from its environment; take nothing
// back on a refusal.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const POWERSHELL = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
const h = vi.hoisted(() => ({
  spawns: [] as Array<{ file: string; args: string | string[]; opts: { cwd: string; env: Record<string, string> } }>,
  writes: [] as string[], logs: [] as string[], lines: [] as string[],
  files: { settings: '', mcp: '', plugin: '' }, res: '', bin: '', settings: {} as Record<string, unknown>,
  /** The hook gateway, when a test has one; and what was taken back (tokens, per-session files). */
  gateway: null as null | { status: () => { listening: boolean; port: number }; registerSession: (id: string) => string; unregisterSession: (id: string) => void },
  takenBack: [] as string[],
}))

vi.mock('node-pty', () => ({
  spawn: (file: string, args: string | string[], opts: { cwd: string; env: Record<string, string> }) => {
    h.spawns.push({ file, args, opts })
    return {
      pid: 7604, process: 'x',
      onData: () => ({ dispose: () => {} }), onExit: () => ({ dispose: () => {} }),
      write: (d: string) => { h.writes.push(String(d)) }, resize: () => {}, kill: () => {},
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
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.res, getDataDirectory: () => os.tmpdir(), registerSetupHandlers: () => {}, writeCliSetupPty: () => {} }))
// Every log sink: info, warn, error and debug alike.
vi.mock('../../../src/main/debug-logger', () => {
  const sink = (...a: unknown[]) => { h.logs.push(a.map(String).join(' ')) }
  return { logInfo: sink, logWarn: sink, logError: sink }
})
vi.mock('../../../src/main/spawn-claude-command', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/main/spawn-claude-command')>()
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
    buildSpawnCommand: () => ({ cmd: POWERSHELL, args: [], env: { Path: 'C:\\Windows\\System32;C:\\Windows', SystemRoot: 'C:\\Windows', HTTPS_PROXY: 'http://app-proxy', CLAUDE_MULTI_SESSION_ID: 'from-the-app', NoDefaultCurrentDirectoryInExePath: '1' } }),
    ingestSessionTelemetry: () => ({ stop: () => {} }),
  }),
}))()))
await (await import('../../helpers/provider-package-parts')).loadProviderPackageParts()
vi.mock('../../../src/main/providers/claude/spawn', () => ({ resolveClaudeBinary: () => ({ cmd: h.bin, source: 'system' }), resolveHostColorScheme: () => 'dark' }))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/canvas/canvas-plugin', () => ({ ensureCanvasPlugin: () => h.files.plugin }))
vi.mock('../../../src/main/hooks', () => ({ getGateway: () => h.gateway, isExactBindSourceActive: () => true }))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => true }))
vi.mock('../../../src/main/hooks/per-session-settings', () => ({
  writeLocalSessionSettings: () => h.files.settings, sessionLaunchedWithoutAppStatusLine: () => true, removeLocalSessionSettings: (id: string) => { h.takenBack.push(`settings ${id}`) },
  writeLocalSessionMcpConfig: () => h.files.mcp, removeLocalSessionMcpConfig: () => {}, removeLocalSessionStatusUrl: () => {},
}))
vi.mock('../../../src/main/claude-account-identity', () => ({
  captureClaudeAccount: () => {}, clearClaudeAccount: () => {}, getAccountIdentity: () => null, pushAccountIdentity: () => {}, startWatchingAccountIdentity: () => {}, stopWatchingAccountIdentity: () => {}, getWatchedProfileId: () => null,
}))
vi.mock('../../../src/main/session-registry', () => ({ updateSessionMeta: () => {}, clearSessionMeta: () => {}, markPtySessionAlive: () => {}, markPtySessionGone: () => {}, isPtySessionLive: () => true }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: (key: string) => (key === 'settings' ? h.settings : {}),
  readConfigChecked: (key: string) => ({ value: key === 'settings' ? h.settings : {}, outcome: 'ok' }),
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
const { _setProfileReadingForTest, _configureLoginEnvForTest, PROFILE_NOT_READ_YET } = await import('../../../src/main/login-env')
const { START_IN_POWERSHELL_ON, CLAUDE_NOT_NATIVE } = await import('../../../src/main/claude-direct-launch')
const { AGENTS_ENV } = await import('../../../src/main/terminal-launch-line')

const fakeWin = { isDestroyed: () => false, webContents: { send: () => {} } } as unknown as Parameters<typeof spawnPty>[0]
/** A made-up profile value no log line may carry. */
const SECRET = 'sk-made-up-profile-value-91c2'
const NATIVE = "C:\\Users\\Zo\u00eb O'Neil [dev]\\.local\\bin\\claude.exe"
/** The same without brackets: a PowerShell line refuses a Claude Code path
 *  holding [ or ] (CLAUDE_BIN_BRACKETS_REFUSAL, unchanged); a direct start
 *  takes it. */
const NATIVE_PS = "C:\\Users\\Zo\u00eb O'Neil\\.local\\bin\\claude.exe"
const BS = '\\'
/** The C runtime's reading of the arguments after the program (claude-direct-launch.test.ts has both rules). */
function crtArgs(text: string): string[] {
  const out: string[] = []
  let i = 0
  const n = text.length
  for (;;) {
    while (i < n && (text[i] === ' ' || text[i] === '\t')) i++
    if (i >= n) break
    let arg = ''
    let quoted = false
    for (;;) {
      let slashes = 0
      while (i < n && text[i] === BS) { slashes++; i++ }
      let copy = true
      if (i < n && text[i] === '"') {
        if (slashes % 2 === 0) { if (quoted && text[i + 1] === '"') i++; else { copy = false; quoted = !quoted } }
        slashes = Math.floor(slashes / 2)
      }
      arg += BS.repeat(slashes)
      if (i >= n || (!quoted && (text[i] === ' ' || text[i] === '\t'))) break
      if (copy) arg += text[i]
      i++
    }
    out.push(arg)
  }
  return out
}

let tmp = ''
let folder = ''
let seq = 0
let SID = ''
const tick = (ms: number) => new Promise((r) => setTimeout(r, ms))

beforeEach(() => {
  SID = `directstart${String(++seq).padStart(15, '0')}`
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-claude-direct-')))
  // The session folder: a space, an accent, an apostrophe and brackets.
  folder = path.join(tmp, "Zo\u00eb O'Neil [proj] (1)")
  fs.mkdirSync(folder)
  h.files.settings = path.join(tmp, "set O'k", 'settings-x.json')
  h.files.mcp = path.join(tmp, 'mcp-x.json')
  h.files.plugin = path.join(tmp, 'plugin dir')
  h.res = path.join(tmp, 'res')
  fs.mkdirSync(path.dirname(h.files.settings))
  fs.writeFileSync(h.files.settings, '{}')
  fs.writeFileSync(h.files.mcp, '{}')
  fs.mkdirSync(h.files.plugin)
  fs.mkdirSync(path.join(h.res, 'scripts'), { recursive: true })
  h.bin = NATIVE
  h.settings = {}
  h.spawns = []
  h.writes = []
  h.logs = []
  h.lines = []
  h.gateway = null
  h.takenBack = []
  // A reading in hand: the profile set a proxy (the app's own value is the
  // same as this process's, so the profile's wins), added a variable, and
  // tried to set the app's session id and the agent templates' variable.
  _configureLoginEnvForTest(null)
  _setProfileReadingForTest({
    changes: [
      { upper: 'HTTPS_PROXY', name: 'HTTPS_PROXY', value: 'http://profile-proxy' },
      { upper: 'MY_TOKEN', name: 'MY_TOKEN', value: SECRET },
      { upper: 'CLAUDE_MULTI_SESSION_ID', name: 'CLAUDE_MULTI_SESSION_ID', value: 'from-the-profile' },
      { upper: 'CCC_AGENTS', name: 'CCC_AGENTS', value: SECRET },
    ],
    startedPath: '', fingerprint: 'f', at: Date.now(),
  })
  process.env.HTTPS_PROXY = 'http://app-proxy'
})
afterEach(() => {
  try { killPty(SID) } catch { /* not started */ }
  _configureLoginEnvForTest(null)
  delete process.env.HTTPS_PROXY
  // TEST CLEANUP GUARD: only this test's own folder under the temp folder.
  if (path.basename(tmp).startsWith('ccc-claude-direct-') && path.dirname(tmp) === fs.realpathSync.native(os.tmpdir())) {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

const AGENTS = [{ name: 'reviewer', description: 'Reviews "it"', prompt: `O'Neil's 100% & C:\\temp\\` }]

describe.skipIf(process.platform !== 'win32')('a local Claude Code tab on Windows, through spawnPty', () => {
  it('a native claude.exe with the profile read: claude.exe itself, the exact line, the session folder, the profile\'s difference, nothing typed', async () => {
    spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: folder, agentsConfig: AGENTS })
    await tick(450)
    expect(h.spawns).toHaveLength(1)
    const { file, args, opts } = h.spawns[0]
    expect(file).toBe(NATIVE)
    expect(typeof args).toBe('string')
    const got = crtArgs(args as string)
    const at = (flag: string) => got[got.indexOf(flag) + 1]
    expect(got.slice(0, 2)).toEqual(['--agents', JSON.stringify({ reviewer: { description: 'Reviews "it"', prompt: `O'Neil's 100% & C:\\temp\\` } })])
    expect(at('--settings')).toBe(h.files.settings)
    expect(at('--mcp-config')).toBe(h.files.mcp)
    expect(at('--plugin-dir')).toBe(h.files.plugin)
    expect(opts.cwd).toBe(folder)
    // The profile's proxy and its own variable; the app's session id; no templates' variable.
    expect(opts.env.HTTPS_PROXY).toBe('http://profile-proxy')
    expect(opts.env.MY_TOKEN).toBe(SECRET)
    expect(opts.env.CLAUDE_MULTI_SESSION_ID).toBe('from-the-app')
    expect(Object.keys(opts.env).some((k) => k.toUpperCase() === AGENTS_ENV)).toBe(false)
    expect(opts.env.NoDefaultCurrentDirectoryInExePath).toBe('1')
    // Nothing typed, no PowerShell line built.
    expect(h.writes).toEqual([])
    expect(h.lines).toEqual([])
    expect(h.logs).toContain(`[pty-manager] Claude ${SID} starts directly, with no PowerShell under the tab`)
    expect(h.logs.some((l) => l.startsWith('[pty-manager] Launching Claude directly in PTY: '))).toBe(true)
    expect(h.logs.some((l) => l.startsWith('[pty-manager] Launching Claude via shell'))).toBe(false)
    for (const l of h.logs) {
      expect(l).not.toContain(SECRET)
      expect(l).not.toContain('profile-proxy')
    }
  })

  it('the Start in PowerShell switch on: PowerShell, then today\'s line typed into it, and the log says why', async () => {
    h.settings = { startClaudeInPowerShell: true }
    h.bin = NATIVE_PS
    spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: folder, agentsConfig: AGENTS })
    await tick(450)
    expect(h.spawns).toHaveLength(1)
    expect(h.spawns[0].file).toBe(POWERSHELL)
    expect(h.spawns[0].opts.env[AGENTS_ENV]).toBeDefined()
    expect(h.spawns[0].opts.env.HTTPS_PROXY).toBe('http://app-proxy')
    expect(h.lines).toHaveLength(1)
    expect(h.writes).toEqual([`${h.lines[0]}\r`])
    expect(h.lines[0]).toContain(`& '${NATIVE_PS.replace(/'/g, "''")}'`)
    expect(h.logs).toContain(`[pty-manager] Claude ${SID} starts through PowerShell: ${START_IN_POWERSHELL_ON}`)
    for (const l of h.logs) expect(l).not.toContain(SECRET)
  })

  it('no profile reading in hand: PowerShell, as today, and the log says why', async () => {
    _configureLoginEnvForTest(null)
    h.bin = NATIVE_PS
    spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: folder })
    await tick(450)
    expect(h.spawns[0].file).toBe(POWERSHELL)
    expect(h.writes).toEqual([`${h.lines[0]}\r`])
    expect(h.logs).toContain(`[pty-manager] Claude ${SID} starts through PowerShell: ${PROFILE_NOT_READ_YET}`)
  })

  it('an npm install: PowerShell, and the line typed is buildClaudeLaunchCommand\'s, byte for byte', async () => {
    h.bin = path.join(tmp, 'npm', 'claude.cmd')
    spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: folder })
    await tick(450)
    expect(h.spawns[0].file).toBe(POWERSHELL)
    expect(h.spawns[0].args).toEqual([])
    expect(h.lines).toHaveLength(1)
    expect(h.writes).toEqual([`${h.lines[0]}\r`])
    expect(h.logs).toContain(`[pty-manager] Claude ${SID} starts through PowerShell: ${CLAUDE_NOT_NATIVE}`)
  })

  it('a direct start refused before anything started (templates too long for Windows): nothing starts, and the reason is thrown', () => {
    const huge = [{ name: 'big', description: 'd', prompt: 'x'.repeat(40_000) }]
    h.gateway = { status: () => ({ listening: true, port: 4100 }), registerSession: (id) => { h.takenBack.push(`minted ${id}`); return 'token' }, unregisterSession: (id) => { h.takenBack.push(`token ${id}`) } }
    expect(() => spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: folder, agentsConfig: huge })).toThrow(/Windows allows 32766/)
    expect(h.spawns).toEqual([])
    // What this launch set up for the program is taken back: its gateway token and its per-session files.
    expect(h.takenBack).toContain(`minted ${SID}`)
    expect(h.takenBack.indexOf(`token ${SID}`)).toBeGreaterThan(h.takenBack.indexOf(`minted ${SID}`))
    expect(h.takenBack.lastIndexOf(`settings ${SID}`)).toBeGreaterThan(h.takenBack.indexOf(`minted ${SID}`))
  })
})
