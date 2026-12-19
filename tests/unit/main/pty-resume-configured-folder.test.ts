// A restored Claude Code tab whose conversation's transcript is kept under the
// tab's own folder, while the first folder the transcript records is a
// subfolder of it (that folder still there, or gone): the launch resumes it,
// in the tab's own folder, instead of opening without it. The REAL spawnPty,
// the real resume checks and real folders (the isolated test home); node-pty
// records, nothing is started.
//
// The order the launch tries: the exact check (the recorded folder), then the
// tab's own folder, then the deleted-worktree recovery. One log line says
// which route was taken. A conversation another tab is live on is never
// resumed; an Ask launch keeps its help folder; a tab whose own folder is
// missing never stands in the home folder for it.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const h = vi.hoisted(() => ({
  procs: [] as Array<{ exit: () => void }>,
  spawns: [] as Array<{ cwd: string; file: string; args: unknown }>,
  writes: [] as string[],
  logs: [] as string[],
  /** The binder's live owner of each conversation, by conversation id. */
  owners: new Map<string, string>(),
  /** A Restart's self-captured conversation: the exact bind's transcript path. */
  exactPath: null as string | null,
  /** What the window was sent, as [channel, payload]. */
  sent: [] as Array<[string, unknown]>,
  /** The logging service: a supervisor that takes every call (null: logging off), and what the launch told its binder and its run row. */
  sup: null as unknown,
  binds: [] as Array<[string, string]>,
  runs: [] as Array<{ projectCwd?: string }>,
  /** The resources folder the launch reads the deployed resume list script from (the temp folder: none there). */
  res: '',
  /** The Claude Code the provider resolves: a bare name (through PowerShell), or a native claude.exe by its full path (a direct start, Windows). */
  bin: 'claude',
  /** Run while the launch writes its own files: after it has asked about node.exe, before the direct start or the line is built. */
  midLaunch: null as (() => void) | null,
}))

vi.mock('node-pty', () => ({
  spawn: (cmd: string, args: unknown, opts: { cwd: string }) => {
    h.spawns.push({ cwd: opts.cwd, file: cmd, args })
    const exits: Array<(e: { exitCode: number }) => void> = []
    let ended = false
    h.procs.push({ exit: () => { if (ended) return; ended = true; for (const cb of [...exits]) cb({ exitCode: 1 }) } })
    return {
      pid: process.pid, process: 'x',
      onData: () => ({ dispose: () => {} }),
      onExit: (cb: (e: { exitCode: number }) => void) => { exits.push(cb); return { dispose: () => {} } },
      write: (d: string) => { h.writes.push(d) }, resize: () => {}, kill: () => {},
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
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.res || os.tmpdir(), getDataDirectory: () => os.tmpdir(), registerSetupHandlers: () => {}, writeCliSetupPty: () => {} }))
vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: (m: string) => { h.logs.push(m) }, logWarn: (m: string) => { h.logs.push(m) }, logError: (m: string) => { h.logs.push(m) }, logDebug: () => {},
}))
vi.mock('../../../src/main/logging/logging-service', () => ({
  getLogSupervisor: () => h.sup,
  getTranscriptBinder: () => ({
    getExactResumeTarget: () => h.exactPath,
    getLatestTranscriptPath: () => null,
    registerRun: (_sid: string, cwd: string) => { h.binds.push(['registerRun', cwd]) },
    notifyTranscriptPath: (_sid: string, p: string) => { h.binds.push(['notifyTranscriptPath', p]) },
    endRun: () => {},
    liveOwnerOf: (uuid: string) => h.owners.get(uuid) ?? null,
  }),
}))
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/conductor-mcp-server')>()),
  getConductorMcpPort: () => 0,
  registerClaudeReviewSession: () => {},
  releaseMcpSessionProvider: () => {},
}))
vi.mock('../../../src/main/providers', async () => (await import('../../helpers/provider-package-parts')).withProviderPackageParts(await (() => ({
  providerCapability: () => ({ enabled: true }),
  getProvider: () => ({ resolveBinary: () => ({ cmd: h.bin, source: 'system' }), buildSpawnCommand: () => ({ cmd: 'pwsh', args: [], env: {} }), ingestSessionTelemetry: () => ({ stop: () => {} }) }),
}))()))
await (await import('../../helpers/provider-package-parts')).loadProviderPackageParts()
vi.mock('../../../src/main/providers/claude/spawn', () => ({ resolveClaudeBinary: () => ({ cmd: h.bin, source: 'system' }), resolveHostColorScheme: () => 'dark' }))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/canvas/canvas-plugin', () => ({ ensureCanvasPlugin: () => null }))
vi.mock('../../../src/main/hooks', () => ({ getGateway: () => null, isExactBindSourceActive: () => true }))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => {} }))
vi.mock('../../../src/main/hooks/per-session-settings', () => ({
  writeLocalSessionSettings: () => null, removeLocalSessionSettings: () => {}, writeLocalSessionMcpConfig: () => { h.midLaunch?.(); return null }, removeLocalSessionMcpConfig: () => {}, removeLocalSessionStatusUrl: () => {},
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
const { claudeProjectDirName } = await import('../../../src/main/logging/transcript-discovery')
const { __markScriptFoldersCheckedForTests, __resetScriptFoldersForTests } = await import('../../../src/main/script-folders')
const { _resetPickerNodeFoundForTest, pickerNodeAnswerKept, warmPickerNodeOnWindows, PICKER_NODE_REUSE_MS } = await import('../../../src/main/spawn-claude-command')
const { armLaunchLookups, _resetLaunchLookupsArmedForTest } = await import('../../../src/main/launch-lookups-armed')
const { _configureLoginEnvForTest, _setProfileReadingForTest } = await import('../../../src/main/login-env')

type SpawnOpts = NonNullable<Parameters<typeof spawnPty>[2]>
const fakeWin = { isDestroyed: () => false, webContents: { send: (ch: string, d: unknown) => { h.sent.push([ch, d]) } } } as unknown as Parameters<typeof spawnPty>[0]
const X = '5a5a5a5a-1111-4111-8111-111111111111'
let tmp = ''
let project = ''
let sub = ''
let seq = 0
let SID = ''

/** Conversation X's transcript where Claude Code keeps it for `folder` (the isolated test home), its first line naming `named`. */
function writeTranscript(folder: string, named: string): string {
  const dir = path.join(os.homedir(), '.claude', 'projects', claudeProjectDirName(folder))
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `${X}.jsonl`)
  fs.writeFileSync(file, `${JSON.stringify({ type: 'user', cwd: named })}\n`)
  return file
}
const claude = (extra: Partial<SpawnOpts>): void => { spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: project, ...extra }) }
/** The Claude launch command, written into the PTY once its shell is up. */
const launchLine = async (): Promise<string> => {
  const deadline = Date.now() + 5_000
  while (!h.writes.some((w) => w.includes('claude')) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 10))
  return h.writes.find((w) => w.includes('claude')) ?? ''
}
/** The resume the launch went with ('none' or a conversation id), from its launch line in the log. */
const lastResume = (): string | undefined => {
  const all = h.logs.filter((l) => l.startsWith('[pty-manager] Launching Claude')).map((l) => /resume=([^)\s]+)/.exec(l)?.[1] ?? '')
  return all[all.length - 1]
}
const said = (needle: string): boolean => h.logs.some((l) => l.includes(needle))
/** The route lines the launch can say: exactly one per launch that had a target. */
const ROUTES = ['T8b exact resume for', 'T8b configured-folder resume for', 'T8b ORPHAN-RECOVERED resume for', 'T8b resume target dropped for']
const routesSaid = (): string[] => ROUTES.filter((r) => said(r))

beforeEach(() => {
  SID = `cfgf${String(++seq).padStart(20, '0')}`
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-cfg-folder-')))
  project = path.join(tmp, 'project')
  sub = path.join(project, 'packages', 'app')
  fs.mkdirSync(project, { recursive: true })
  h.procs = []; h.spawns = []; h.writes = []; h.logs = []; h.sent = []
  h.owners.clear()
  h.exactPath = null
  h.sup = null; h.binds = []; h.runs = []
  // The resources folder: its scripts folder made this user's alone, as the start does, and no resume list script in it.
  h.bin = 'claude'
  h.midLaunch = null
  h.res = path.join(tmp, 'res')
  fs.mkdirSync(path.join(h.res, 'scripts'), { recursive: true, mode: 0o700 })
  __markScriptFoldersCheckedForTests(h.res)
  _resetPickerNodeFoundForTest()
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  __resetScriptFoldersForTests()
  _resetPickerNodeFoundForTest()
  _resetLaunchLookupsArmedForTest()
  _configureLoginEnvForTest(null)
  for (const p of h.procs) p.exit()
  try { killPty(SID, { reason: 'close' }) } catch { /* not started */ }
  fs.rmSync(path.join(os.homedir(), '.claude', 'projects'), { recursive: true, force: true })
  fs.rmSync(tmp, { recursive: true, force: true })
})

describe('a transcript kept under the tab\'s own folder, its first line naming a subfolder of it', () => {
  it('the subfolder still exists: the conversation is resumed in the tab\'s own folder', async () => {
    fs.mkdirSync(sub, { recursive: true })
    writeTranscript(project, sub)
    claude({ resume: { uuid: X, cwd: sub } })
    expect(lastResume()).toBe(X)
    expect(h.spawns[0].cwd).toBe(project)
    expect(await launchLine()).toContain(`--resume ${X}`)
    expect(routesSaid()).toEqual(['T8b configured-folder resume for'])
  })

  it('the subfolder is gone: the same', async () => {
    writeTranscript(project, sub)
    claude({ resume: { uuid: X, cwd: sub } })
    expect(lastResume()).toBe(X)
    expect(h.spawns[0].cwd).toBe(project)
    expect(await launchLine()).toContain(`--resume ${X}`)
    expect(routesSaid()).toEqual(['T8b configured-folder resume for'])
  })

  it('its log line says only what is true: not resumable in the folder the transcript names', () => {
    fs.mkdirSync(sub, { recursive: true })
    writeTranscript(project, sub)
    claude({ resume: { uuid: X, cwd: sub } })
    const line = h.logs.find((l) => l.includes('T8b configured-folder resume for')) ?? ''
    expect(line).toContain('(not resumable in the folder its transcript names, ')
    expect(line).not.toContain('holds none')
  })

  it('the folder the transcript names is gone yet its projects folder holds a copy: the same line, which does not say the folder holds none', () => {
    // The exact check fails because the FOLDER is missing, not because the transcript is, and the tab's own folder holds one too.
    writeTranscript(sub, sub)
    writeTranscript(project, sub)
    claude({ resume: { uuid: X, cwd: sub } })
    expect(lastResume()).toBe(X)
    expect(h.spawns[0].cwd).toBe(project)
    expect(routesSaid()).toEqual(['T8b configured-folder resume for'])
    const line = h.logs.find((l) => l.includes('T8b configured-folder resume for')) ?? ''
    expect(line).toContain('(not resumable in the folder its transcript names, ')
    expect(line).not.toContain('holds none')
  })

  it('a Restart (the conversation self-captured from the transcript) finds it the same way', async () => {
    fs.mkdirSync(sub, { recursive: true })
    h.exactPath = writeTranscript(project, sub)
    claude({})
    expect(lastResume()).toBe(X)
    expect(h.spawns[0].cwd).toBe(project)
    expect(routesSaid()).toEqual(['T8b configured-folder resume for'])
  })

  it('the transcript is in neither place: dropped, as today, and the log says so', () => {
    fs.mkdirSync(sub, { recursive: true })
    claude({ resume: { uuid: X, cwd: sub } })
    expect(lastResume()).toBe('none')
    expect(h.spawns[0].cwd).toBe(project)
    expect(routesSaid()).toEqual(['T8b resume target dropped for'])
  })

  it('the exact route still wins when the recorded folder holds it too', async () => {
    fs.mkdirSync(sub, { recursive: true })
    writeTranscript(sub, sub)
    writeTranscript(project, sub)
    claude({ resume: { uuid: X, cwd: sub } })
    expect(lastResume()).toBe(X)
    expect(h.spawns[0].cwd).toBe(sub)
    expect(await launchLine()).toContain(`--resume ${X}`)
    expect(routesSaid()).toEqual(['T8b exact resume for'])
  })

  it('a conversation another tab is live on is still refused', () => {
    fs.mkdirSync(sub, { recursive: true })
    writeTranscript(project, sub)
    h.owners.set(X, 'tab-b')
    claude({ resume: { uuid: X, cwd: sub } })
    expect(lastResume()).toBe('none')
    expect(said(`T8b resume target dropped for ${SID}: tab tab-b is live on conversation ${X}`)).toBe(true)
    // No route resumed it: the one line is the refusal, said before any route is tried.
    expect(routesSaid().filter((r) => !r.includes('dropped'))).toEqual([])
  })

  it('a bad conversation id is not resumed, whatever is on disk', () => {
    fs.mkdirSync(sub, { recursive: true })
    writeTranscript(project, sub)
    claude({ resume: { uuid: 'not-a-conversation-id', cwd: sub } })
    expect(lastResume()).toBe('none')
    expect(routesSaid()).toEqual(['T8b resume target dropped for'])
  })

  it('the tab\'s own folder missing: the home folder does not stand in for it', () => {
    const gone = path.join(tmp, 'gone')
    // The home folder keeps a transcript of the conversation; the tab's own folder is not there.
    writeTranscript(os.homedir(), path.join(gone, 'sub'))
    claude({ cwd: gone, resume: { uuid: X, cwd: path.join(gone, 'sub') } })
    expect(lastResume()).toBe('none')
    expect(routesSaid()).toEqual(['T8b resume target dropped for'])
  })

  it('a tab configured to the home folder resumes what is stored there', async () => {
    writeTranscript(os.homedir(), path.join(os.homedir(), 'sub'))
    claude({ cwd: os.homedir(), resume: { uuid: X, cwd: path.join(os.homedir(), 'sub') } })
    expect(lastResume()).toBe(X)
    expect(h.spawns[0].cwd).toBe(os.homedir())
    expect(await launchLine()).toContain(`--resume ${X}`)
    expect(routesSaid()).toEqual(['T8b configured-folder resume for'])
  })

  it('a deleted worktree is still recovered after the tab\'s own folder is tried: the transcript moves into the tab\'s own folder', async () => {
    const dead = path.join(project, '.claude', 'worktrees', 'gone')
    writeTranscript(dead, dead)
    claude({ resume: { uuid: X, cwd: dead } })
    expect(lastResume()).toBe(X)
    expect(h.spawns[0].cwd).toBe(project)
    expect(routesSaid()).toEqual(['T8b ORPHAN-RECOVERED resume for'])
    expect(fs.existsSync(path.join(os.homedir(), '.claude', 'projects', claudeProjectDirName(project), `${X}.jsonl`))).toBe(true)
  })

  it('moves and copies nothing: the transcript stays where Claude Code wrote it', () => {
    fs.mkdirSync(sub, { recursive: true })
    const file = writeTranscript(project, sub)
    const before = fs.readdirSync(path.join(os.homedir(), '.claude', 'projects')).sort()
    claude({ resume: { uuid: X, cwd: sub } })
    expect(fs.existsSync(file)).toBe(true)
    expect(fs.readdirSync(path.join(os.homedir(), '.claude', 'projects')).sort()).toEqual(before)
  })
})

describe('an Ask launch keeps its help folder', () => {
  it('its conversation kept under the help folder, its first line naming a subfolder: resumed, in the help folder', async () => {
    const help = path.join(tmp, 'res', 'help')
    fs.mkdirSync(path.join(help, 'deep'), { recursive: true })
    writeTranscript(help, path.join(help, 'deep'))
    claude({ cwd: help, isAsk: true, resume: { uuid: X, cwd: path.join(help, 'deep') } })
    expect(h.spawns[0].cwd).toBe(help)
    expect(await launchLine()).toContain(`--resume ${X}`)
  })

  it('a conversation of another folder is not resumed: started afresh in the help folder, as before', async () => {
    const help = path.join(tmp, 'res', 'help')
    const old = path.join(tmp, 'res-before', 'help')
    fs.mkdirSync(help, { recursive: true })
    fs.mkdirSync(old, { recursive: true })
    writeTranscript(old, old)
    claude({ cwd: help, isAsk: true, resume: { uuid: X, cwd: old } })
    expect(h.spawns[0].cwd).toBe(help)
    expect(await launchLine()).not.toContain('--resume')
  })
})

describe('a conversation that still cannot be found is said to the tab', () => {
  // The tab's start-note channel, and the word on it (src/shared/resume-not-found.ts); the tab turns it into a state and one action.
  const CHANNEL = (): string => `pty:usualPathNote:${SID}`
  const notes = (): unknown[] => h.sent.filter(([ch]) => ch === CHANNEL()).map(([, d]) => d)

  it('a conversation found under the tab\'s own folder: nothing to say', () => {
    fs.mkdirSync(sub, { recursive: true })
    writeTranscript(project, sub)
    claude({ resume: { uuid: X, cwd: sub } })
    expect(notes()).toEqual([])
  })

  it('the exact route: nothing to say', () => {
    fs.mkdirSync(sub, { recursive: true })
    writeTranscript(sub, sub)
    claude({ resume: { uuid: X, cwd: sub } })
    expect(notes()).toEqual([])
  })

  it('a deleted worktree recovered: nothing to say', () => {
    const dead = path.join(project, '.claude', 'worktrees', 'gone')
    writeTranscript(dead, dead)
    claude({ resume: { uuid: X, cwd: dead } })
    expect(notes()).toEqual([])
  })

  it('a conversation another tab is live on starts without it: its own reason is in the log, no "not found" on the tab', () => {
    writeTranscript(project, sub)
    h.owners.set(X, 'tab-b')
    claude({ resume: { uuid: X, cwd: sub } })
    expect(notes()).toEqual([])
  })

  it('a tab that has no conversation to resume: nothing to say', () => {
    claude({})
    expect(notes()).toEqual([])
  })

  // Which word, from where the conversation is asked for and what the resume list can do on this computer. Decided once, in one
  // place (providers/claude/local-launch.ts), from the one answer the launch line is built from, so a restored tab (its list not
  // asked for) and a restarted one (a Restart, a Recover, a Switch account: its list asked for) follow one rule:
  //  - the list is what starts (asked for, and it can): nothing to say, the list is the answer;
  //  - it can start but this launch does not open it: Pick one (the first word), a Restart that opens it;
  //  - it cannot start (its script is not deployed; on Windows no node.exe to run it): the state alone (the second word),
  //    because the press of Pick one could only start another empty conversation.
  const LIST = 'conversation-not-found'
  const NO_LIST = 'conversation-not-found-no-list'
  const DEPLOY = (): void => { fs.writeFileSync(path.join(h.res, 'scripts', 'resume-picker.js'), '// picker\n', { mode: 0o600 }) }
  /** Windows: the node.exe the list is started with, found on a PATH of its own, in `folder` (none when `withNode` is false). */
  const NODE_ON_PATH = (withNode: boolean, folder = 'bin'): void => {
    const bin = path.join(tmp, folder)
    fs.mkdirSync(bin, { recursive: true })
    if (withNode) fs.writeFileSync(path.join(bin, 'node.exe'), '')
    vi.stubEnv('PATH', bin)
    _resetPickerNodeFoundForTest()
  }
  const WIN = process.platform === 'win32'
  /** A restored tab: its persisted target, found nowhere. */
  const restored = (extra: Partial<SpawnOpts>): void => { fs.mkdirSync(sub, { recursive: true }); claude({ resume: { uuid: X, cwd: sub }, ...extra }) }
  /** A Restart: the conversation the tab captured itself, found nowhere. */
  const restarted = (extra: Partial<SpawnOpts>): void => {
    h.exactPath = path.join(tmp, 'nowhere', `${X}.jsonl`)
    fs.mkdirSync(path.dirname(h.exactPath), { recursive: true })
    fs.writeFileSync(h.exactPath, `${JSON.stringify({ type: 'user', cwd: sub })}\n`)
    claude(extra)
  }
  const ROUTES: Array<[string, (extra: Partial<SpawnOpts>) => void]> = [['a restored tab', restored], ['a Restart', restarted]]
  // [what the list can do, how this computer is set up, what a launch that does NOT ask for the list says, what a launch that asks for it says, whether it is Windows only]
  const STATES: Array<{ state: string; set: () => void; notAsked: string[]; asked: string[]; windowsOnly?: true }> = [
    { state: 'the list can start', set: () => { DEPLOY(); if (WIN) NODE_ON_PATH(true) }, notAsked: [LIST], asked: [] },
    { state: 'its script is not deployed', set: () => { if (WIN) NODE_ON_PATH(true) }, notAsked: [NO_LIST], asked: [NO_LIST] },
    { state: 'Windows, its script is deployed but there is no node.exe to run it', set: () => { DEPLOY(); NODE_ON_PATH(false) }, notAsked: [NO_LIST], asked: [NO_LIST], windowsOnly: true },
  ]
  for (const [route, go] of ROUTES) {
    for (const asked of [false, true]) {
      for (const st of STATES) {
        const says = asked ? st.asked : st.notAsked
        const word = says.length === 0 ? 'nothing (the list is the answer)' : says[0] === LIST ? 'Pick one' : 'no action'
        it.skipIf(st.windowsOnly === true && !WIN)(`${route}, the list ${asked ? '' : 'not '}asked for, ${st.state}: ${word}`, async () => {
          st.set()
          go(asked ? { useResumePicker: true } : {})
          expect(lastResume()).toBe('none')
          expect((await launchLine()).includes('resume-picker.js')).toBe(asked && says.length === 0)
          expect(notes()).toEqual(says)
        })
      }
    }
  }

  // Windows: node.exe is still being looked for (the look off the event loop has not answered). That is a slow check, not a "no":
  // it counts as can start, so Pick one is never withheld for it, whether or not this launch asked for the list.
  for (const asked of [false, true]) {
    it.skipIf(!WIN)(`Windows, node.exe is still being looked for, the list ${asked ? '' : 'not '}asked for: Pick one (a slow check is not a no)`, async () => {
      DEPLOY()
      NODE_ON_PATH(true)
      armLaunchLookups()
      restored(asked ? { useResumePicker: true } : {})
      expect(lastResume()).toBe('none')
      expect(await launchLine()).not.toContain('resume-picker.js')
      expect(notes()).toEqual([LIST])
    })
  }

  // Windows, a direct start (a native claude.exe named by its full path, with the profile's reading in hand): nothing is typed and
  // the program is started by its path, so a PowerShell line's refusal of a path holding [ or ] does not apply. The list's node is
  // asked about with `direct`, and the tab's word comes from that same answer: node.exe in a folder named like b[1] starts the list
  // (and is no reason to say the list cannot start), no node.exe is told once. Through PowerShell the same folder cannot start it.
  describe.skipIf(!WIN)('Windows, Claude Code named by its full path (a direct start)', () => {
    const BRACKETS = 'b[1]'
    const nodeIn = (folder: string): string => path.join(tmp, folder, 'node.exe')
    beforeEach(() => {
      h.bin = path.join(tmp, 'native', 'claude.exe')
      _configureLoginEnvForTest(null)
      _setProfileReadingForTest(null)
    })
    /** The program node-pty was started with (lower case: a path is compared, not its spelling). */
    const started = (): string => (h.spawns[0]?.file ?? '').toLowerCase()
    const argsOf = (): string => String(h.spawns[0]?.args ?? '')

    for (const [route, go] of ROUTES) {
      it(`${route}, the list asked for and its node.exe in a folder named like ${BRACKETS}: the list starts, directly, and nothing is said`, () => {
        DEPLOY()
        NODE_ON_PATH(true, BRACKETS)
        go({ useResumePicker: true })
        expect(lastResume()).toBe('none')
        expect(h.writes).toEqual([])
        expect(started()).toBe(nodeIn(BRACKETS).toLowerCase())
        expect(argsOf()).toContain('resume-picker.js')
        expect(notes()).toEqual([])
      })

      it(`${route}, the list asked for and no node.exe: Claude Code starts by its path, and the tab is told once that the list cannot start`, () => {
        DEPLOY()
        NODE_ON_PATH(false, BRACKETS)
        go({ useResumePicker: true })
        expect(lastResume()).toBe('none')
        expect(h.writes).toEqual([])
        expect(started()).toBe(h.bin.toLowerCase())
        expect(argsOf()).not.toContain('resume-picker.js')
        expect(notes()).toEqual([NO_LIST])
      })

      it(`${route}, the list not asked for and its node.exe in a folder named like ${BRACKETS}: Claude Code starts, and the tab is offered Pick one`, () => {
        DEPLOY()
        NODE_ON_PATH(true, BRACKETS)
        go({})
        expect(lastResume()).toBe('none')
        expect(started()).toBe(h.bin.toLowerCase())
        expect(notes()).toEqual([LIST])
      })

      it(`${route}, the list not asked for and no node.exe: the tab is told it cannot start`, () => {
        DEPLOY()
        NODE_ON_PATH(false, BRACKETS)
        go({})
        expect(started()).toBe(h.bin.toLowerCase())
        expect(notes()).toEqual([NO_LIST])
      })
    }

    it(`the same ${BRACKETS} node.exe through PowerShell (a bare claude): the line does not start a program from such a path, the list cannot start, and the tab is told so`, async () => {
      h.bin = 'claude'
      DEPLOY()
      NODE_ON_PATH(true, BRACKETS)
      restarted({ useResumePicker: true })
      expect(await launchLine()).not.toContain('resume-picker.js')
      expect(notes()).toEqual([NO_LIST])
    })
  })

  // Windows, main started: a launch asks about node.exe once, from the answer the app keeps for a minute. That answer can run out
  // while the launch builds what it starts; a second question then has none to read, and the list would be left out with nothing said.
  for (const [how, bin] of [['a direct start', path.join('native', 'claude.exe')], ['through PowerShell', null]] as const) {
    it.skipIf(!WIN)(`Windows, ${how}: the kept answer about node.exe runs out while the launch is built, and the list starts all the same`, async () => {
      DEPLOY()
      NODE_ON_PATH(true)
      if (bin !== null) {
        h.bin = path.join(tmp, bin)
        _configureLoginEnvForTest(null)
        _setProfileReadingForTest(null)
      }
      armLaunchLookups()
      await warmPickerNodeOnWindows()
      const now = performance.now.bind(performance)
      let later = 0
      vi.spyOn(performance, 'now').mockImplementation(() => now() + later)
      const keptAtTheStart = pickerNodeAnswerKept()
      let keptAfter: boolean | null = null
      h.midLaunch = () => { later = PICKER_NODE_REUSE_MS + 1_000; keptAfter = pickerNodeAnswerKept() }
      restored({ useResumePicker: true })
      expect([keptAtTheStart, keptAfter]).toEqual([true, false])
      const started = bin !== null ? String(h.spawns[0]?.args ?? '') : await launchLine()
      expect(started).toContain('resume-picker.js')
      expect(h.writes.length === 0, 'nothing is typed at a direct start').toBe(bin !== null)
      expect(notes()).toEqual([])
    })
  }

  it('a conversation found, the list asked for: nothing to say, whatever starts', () => {
    fs.mkdirSync(sub, { recursive: true })
    writeTranscript(project, sub)
    claude({ resume: { uuid: X, cwd: sub }, useResumePicker: true })
    expect(lastResume()).toBe(X)
    expect(notes()).toEqual([])
  })
})

describe('every consumer of the launch folder gets the tab\'s own folder and the transcript found there', () => {
  // The logging run's folder (the Logs page's Resume reads it back), the transcript bind that is made at once, and the
  // heuristic bind's scan folder are all the launch folder and the conversation the launch resumed: with the resume
  // found under the tab's own folder, that is the tab's own folder and the transcript under it, never the recorded one.
  it('the run row, the heuristic bind\'s folder and the transcript bind', () => {
    h.sup = new Proxy({}, { get: (_t, k) => (k === 'runStart' ? (r: { projectCwd?: string }) => { h.runs.push(r) } : () => {}) })
    fs.mkdirSync(sub, { recursive: true })
    const file = writeTranscript(project, sub)
    claude({ resume: { uuid: X, cwd: sub } })
    expect(lastResume()).toBe(X)
    expect(h.runs.map((r) => r.projectCwd)).toEqual([project])
    expect(h.binds).toContainEqual(['registerRun', project])
    expect(h.binds).toContainEqual(['notifyTranscriptPath', file])
    expect(h.binds.filter(([k]) => k === 'registerRun').map(([, v]) => v)).not.toContain(sub)
  })

  it('a start that dropped the conversation binds nothing at once, as before', () => {
    h.sup = new Proxy({}, { get: (_t, k) => (k === 'runStart' ? (r: { projectCwd?: string }) => { h.runs.push(r) } : () => {}) })
    fs.mkdirSync(sub, { recursive: true })
    claude({ resume: { uuid: X, cwd: sub } })
    expect(h.binds.filter(([k]) => k === 'notifyTranscriptPath')).toEqual([])
    expect(h.runs.map((r) => r.projectCwd)).toEqual([project])
  })
})
