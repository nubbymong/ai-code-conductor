// 2.1.3-beta.34 (lane NS): a local Claude Code tab hands Claude Code its name
// at every start, through the real spawnPty. TerminalView names every spawn
// with the tab's name as it is then (configLabel: its own name, else its
// config's), so a fresh start, a Restart, an exact resume (a restored tab, a
// carried conversation, an account switch) and the resume list all carry it,
// and a rename in the app reaches the next start:
//  - a line typed into the shell (every start off Windows; on Windows the
//    Start in PowerShell switch and an npm install): the session's variable
//    holds the name, written for the shell (sessionNameEnvValue), and the line
//    carries `--name` and only the variable's reference, after the app's
//    options and before the user's words;
//  - a direct start on Windows: `--name` and the name as its own argument,
//    exactly, and no variable;
//  - an Ask Conductor tab and a terminal: no name.
// node-pty records; no process starts.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const POWERSHELL = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
const h = vi.hoisted(() => ({
  spawns: [] as Array<{ file: string; args: string | string[]; opts: { cwd: string; env: Record<string, string> } }>,
  writes: [] as string[], lines: [] as string[],
  files: { settings: '', mcp: '', plugin: '' }, res: '', bin: '', settings: {} as Record<string, unknown>, spawnEnv: {} as Record<string, string>,
}))

vi.mock('node-pty', () => ({
  spawn: (file: string, args: string | string[], opts: { cwd: string; env: Record<string, string> }) => {
    h.spawns.push({ file, args, opts: { cwd: opts.cwd, env: { ...opts.env } } })
    return {
      pid: 7605, process: 'x',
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
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))
// The Windows picker case assumes node.exe is found: answered here, never by this runner's PATH.
vi.mock('../../../src/main/windows-programs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/main/windows-programs')>()
  return { ...actual, findOnWindowsPath: (...a: Parameters<typeof actual.findOnWindowsPath>) => (a[0].length === 1 && a[0][0] === 'node.exe' ? 'C:\\nodejs\\node.exe' : actual.findOnWindowsPath(...a)) }
})
vi.mock('../../../src/main/spawn-claude-command', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/main/spawn-claude-command')>()
  return {
    ...actual,
    resolveResumeLaunch: (target?: { uuid: string; cwd: string }) => (target ? { resumeUuid: target.uuid, claudeCwd: target.cwd } : null),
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
    buildSpawnCommand: () => ({ cmd: POWERSHELL, args: [], env: { Path: 'C:\\Windows\\System32;C:\\Windows', SystemRoot: 'C:\\Windows', CLAUDE_MULTI_SESSION_ID: 'from-the-app', ...h.spawnEnv } }),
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
const { _setProfileReadingForTest, _configureLoginEnvForTest } = await import('../../../src/main/login-env')
const { __markScriptFoldersCheckedForTests, __resetScriptFoldersForTests } = await import('../../../src/main/script-folders')
const { SESSION_NAME_ENV, sessionNameEnvValue, sessionNameRef } = await import('../../../src/main/session-name-launch')
const { cleanSessionName } = await import('../../../src/shared/session-name')

const fakeWin = { isDestroyed: () => false, webContents: { send: () => {} } } as unknown as Parameters<typeof spawnPty>[0]
const WIN = process.platform === 'win32'
const BS = '\\'
const UUID = '11111111-2222-3333-4444-555555555555'
const NATIVE = `C:${BS}Users${BS}Jo Smith${BS}.local${BS}bin${BS}claude.exe`
const NAME = "Zo\u00eb's \"big\" fix & $(id) `x` | 100% ^ C:\\temp\\"
const RENAMED = "renamed in the app: it's done; rm -rf ~"
const tick = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** The C runtime's reading of a command line after the program. */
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
let seq = 0
let SID = ''

beforeEach(() => {
  SID = `sessname${String(++seq).padStart(18, '0')}`
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-session-name-')))
  h.files.settings = path.join(tmp, 'settings-x.json')
  h.files.mcp = path.join(tmp, 'mcp-x.json')
  h.files.plugin = path.join(tmp, 'plugin')
  h.res = path.join(tmp, 'res')
  fs.writeFileSync(h.files.settings, '{}')
  fs.writeFileSync(h.files.mcp, '{}')
  fs.mkdirSync(h.files.plugin)
  fs.mkdirSync(path.join(h.res, 'scripts'), { recursive: true, mode: 0o700 })
  // Windows: the shell route (the Start in PowerShell switch); elsewhere it is the only one.
  h.bin = WIN ? NATIVE : 'claude'
  h.settings = WIN ? { startClaudeInPowerShell: true } : {}
  h.spawnEnv = {}
  h.spawns = []
  h.writes = []
  h.lines = []
  _configureLoginEnvForTest(null)
})
afterEach(() => {
  try { killPty(SID) } catch { /* not started */ }
  __resetScriptFoldersForTests()
  _configureLoginEnvForTest(null)
  // TEST CLEANUP GUARD: only this test's own folder under the temp folder.
  if (path.basename(tmp).startsWith('ccc-session-name-') && path.dirname(tmp) === fs.realpathSync.native(os.tmpdir())) {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

/** The launch line typed into the shell, and the environment the shell got. */
const launched = async (): Promise<{ line: string; env: Record<string, string> }> => {
  const deadline = Date.now() + 5_000
  while (h.lines.length === 0 && Date.now() < deadline) await tick(10)
  return { line: h.lines[h.lines.length - 1] ?? '', env: h.spawns[h.spawns.length - 1]?.opts.env ?? {} }
}
const valueOf = (name: string): string => sessionNameEnvValue(cleanSessionName(name)!, WIN)!
const flag = ` --name ${sessionNameRef(WIN)} `

describe('a line typed into the shell: the name rides the session\'s variable', () => {
  // Mutation to prove this can fail: drop the variable from finalSpawnEnv.
  it('a fresh start: the variable holds the name, and the line names it after the app\'s options, before the user\'s words', async () => {
    spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: tmp, configLabel: NAME, extraArgs: '--verbose' } as never)
    const { line, env } = await launched()
    expect(env[SESSION_NAME_ENV]).toBe(valueOf(NAME))
    expect(line).toContain(flag)
    expect(line.indexOf(' --settings ')).toBeLessThan(line.indexOf(' --name '))
    expect(line.indexOf(' --name ')).toBeLessThan(line.indexOf('--verbose'))
    // The name itself is never on the line.
    expect(line).not.toContain('big')
  })

  it('an exact resume (a restored tab, a carried conversation, an account switch): the same', async () => {
    fs.mkdirSync(path.join(tmp, 'conv'))
    spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: tmp, configLabel: NAME, resume: { uuid: UUID, cwd: path.join(tmp, 'conv') } } as never)
    const { line, env } = await launched()
    expect(line).toContain(`--resume ${UUID} `)
    expect(line).toContain(flag.trimEnd())
    expect(env[SESSION_NAME_ENV]).toBe(valueOf(NAME))
  })

  it('the resume list: the same, handed on through it', async () => {
    fs.writeFileSync(path.join(h.res, 'scripts', 'resume-picker.js'), '// picker\n', { mode: 0o600 })
    __markScriptFoldersCheckedForTests(h.res)
    spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: tmp, configLabel: NAME, useResumePicker: true } as never)
    const { line, env } = await launched()
    expect(line).toContain('resume-picker.js')
    expect(line).toContain(flag.trimEnd())
    expect(env[SESSION_NAME_ENV]).toBe(valueOf(NAME))
  })

  // Mutation to prove this can fail: read the name once per tab rather than per spawn.
  it('a Restart after a rename in the app: the new name', async () => {
    spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: tmp, configLabel: NAME } as never)
    expect((await launched()).env[SESSION_NAME_ENV]).toBe(valueOf(NAME))
    killPty(SID)
    h.lines = []
    spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: tmp, configLabel: RENAMED } as never)
    const { line, env } = await launched()
    expect(env[SESSION_NAME_ENV]).toBe(valueOf(RENAMED))
    expect(line).toContain(flag.trimEnd())
  })

  // Review finding 5 (fixer round). Mutation to prove this can fail: drop
  // the user's extra arguments from launchSessionName's reading.
  it('the user\'s own --name in the extra arguments: no variable, no reference, theirs is the only name', async () => {
    spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: tmp, configLabel: NAME, extraArgs: '--name mine' } as never)
    const { line, env } = await launched()
    expect(env[SESSION_NAME_ENV]).toBeUndefined()
    expect(line).not.toContain(sessionNameRef(WIN))
    expect(line.split('--name').length - 1, line).toBe(1)
  })

  it('an Ask Conductor tab: no name', async () => {
    spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: tmp, configLabel: 'Ask Conductor', isAsk: true } as never)
    const { line, env } = await launched()
    expect(env[SESSION_NAME_ENV]).toBeUndefined()
    expect(line).not.toContain('--name')
  })

  it('no name (nothing left of it): no variable, and the line is as before', async () => {
    spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: tmp, configLabel: ' \t ' } as never)
    const { line, env } = await launched()
    expect(env[SESSION_NAME_ENV]).toBeUndefined()
    expect(line).not.toContain('--name')
  })
})

describe.skipIf(!WIN)('Windows: an exclamation mark, by the Claude Code that will run', () => {
  const NPM = `C:${BS}Users${BS}Jo Smith${BS}AppData${BS}Roaming${BS}npm${BS}claude.cmd`
  // Mutation to prove this can fail: write either value with no look at the launcher.
  it('stays in the name and in the opening text for an .exe, and is U+FF01 in both for an npm launcher', async () => {
    h.spawnEnv = { CCC_ASK_PROMPT: 'set before the launcher was known' }
    for (const [bin, mark] of [[NATIVE, '!'], [NPM, '\uff01']]) {
      h.bin = bin
      h.lines = []
      spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: tmp, configLabel: 'done!', startFrom: true, askPrompt: 'It works! 5%' } as never)
      const { line, env } = await launched()
      expect(line).toMatch(/ -- \S+; exit$/)
      expect(env[SESSION_NAME_ENV], bin).toBe(`"done${mark}"`)
      expect(env.CCC_ASK_PROMPT, bin).toBe(`It works${mark} 5\uff05 `)
      killPty(SID)
    }
  })

  // Mutation to prove this can fail: start the shell before the options are built, or leave the text as it was.
  it('an opening text too long for an npm launcher\'s line is cut to the room its own line leaves; the rest is whole, and an .exe gets every character', async () => {
    const text = 'carry on from here '.repeat(430).slice(0, 7999).trimEnd() + '.'
    const agentsConfig = [{ name: 'reviewer', description: 'Reviews a change', prompt: 'Read the change and say what is wrong. '.repeat(20) }]
    h.spawnEnv = { CCC_ASK_PROMPT: 'set before the launcher was known' }
    const start = async (bin: string) => {
      h.bin = bin
      h.lines = []
      h.spawns = []
      spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: tmp, configLabel: 'A tab', startFrom: true, askPrompt: text, agentsConfig, extraArgs: '--verbose', model: 'opus' } as never)
      const got = await launched()
      expect(h.spawns).toHaveLength(1)
      killPty(SID)
      return got
    }
    const exe = await start(NATIVE)
    expect(exe.env.CCC_ASK_PROMPT).toBe(`${text} `)
    const { line, env } = await start(NPM)
    const value = env.CCC_ASK_PROMPT
    expect(value.endsWith('… ')).toBe(true)
    expect(text.startsWith(value.slice(0, -2))).toBe(true)
    // the line is the one the .exe gets, but for the launcher itself and the program lookup before it
    const options = (l: string) => l.slice(l.indexOf(" --"))
    expect(options(line)).toBe(options(exe.line))
    for (const part of [h.files.settings, h.files.mcp, h.files.plugin, '--verbose', 'opus']) expect(line).toContain(part)
    // as cmd.exe reads it: the launcher and every option with the variables' values in their place
    const run = line.slice(line.indexOf('& ') + 2, line.lastIndexOf('; exit'))
      .replace('${env:CCC_AGENTS}', () => env.CCC_AGENTS).replace(sessionNameRef(true), () => env[SESSION_NAME_ENV]).replace('$env:CCC_ASK_PROMPT', () => `"${value}"`)
    expect(run).toContain(value)
    expect(run.length + NPM.length).toBeLessThan(8191 - 200)
    expect(run.length + NPM.length).toBeGreaterThan(8191 - 300)
  })

  it('under 200 characters left: the tab starts without the opening text and is told so in one fixed word', async () => {
    const sent: unknown[][] = []
    const win = { isDestroyed: () => false, webContents: { send: (...a: unknown[]) => { sent.push(a) } } } as unknown as Parameters<typeof spawnPty>[0]
    const told = () => sent.filter((a) => a[1] === 'opening-text-not-sent')
    h.spawnEnv = { CCC_ASK_PROMPT: 'set before the launcher was known' }
    h.bin = NPM
    const start = async (askPrompt: string, agentsChars: number) => {
      h.lines = []
      spawnPty(win, SID, { cols: 100, rows: 30, cwd: tmp, startFrom: true, askPrompt, agentsConfig: [{ name: 'reviewer', description: 'Reviews', prompt: 'x'.repeat(agentsChars) }] } as never)
      const got = await launched()
      killPty(SID)
      return got
    }
    const long = 'carry on '.repeat(400).trim()
    // what the line leaves with a short template: the template then grows until 150 characters are left
    const left = (await start('carry on '.repeat(880).trim(), 100)).env.CCC_ASK_PROMPT.length
    expect(told()).toHaveLength(0)
    const none = await start(long, 100 + left - 150)
    expect(none.env.CCC_ASK_PROMPT).toBeUndefined()
    expect(none.line).not.toContain('CCC_ASK_PROMPT')
    expect(none.line).not.toContain(' -- ')
    expect(none.line).toContain('--agents')
    expect(told()).toEqual([[`pty:usualPathNote:${SID}`, 'opening-text-not-sent']])
    // a text that does fit there goes as it is
    expect((await start('carry on', 100 + left - 150)).env.CCC_ASK_PROMPT).toBe('carry on ')
    expect(told()).toHaveLength(1)
  })

  it('a launch its line refuses starts no shell, also with an opening text', () => {
    h.spawnEnv = { CCC_ASK_PROMPT: 'set before the launcher was known' }
    h.bin = NPM
    h.files.settings = path.join(tmp, '100% mine.json')
    fs.writeFileSync(h.files.settings, '{}')
    expect(() => spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: tmp, startFrom: true, askPrompt: 'carry on' } as never)).toThrow(/claude\.cmd or claude\.bat launcher/)
    expect(h.spawns).toHaveLength(0)
  })

  it('the resume list: by the Claude Code it starts', async () => {
    fs.writeFileSync(path.join(h.res, 'scripts', 'resume-picker.js'), '// picker\n', { mode: 0o600 })
    __markScriptFoldersCheckedForTests(h.res)
    spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: tmp, configLabel: 'done!', useResumePicker: true } as never)
    const { line, env } = await launched()
    expect(line).toContain('resume-picker.js')
    expect(env[SESSION_NAME_ENV]).toBe('"done!"')
  })
})

describe.skipIf(!WIN)('a direct start on Windows: the name as its own argument', () => {
  // Mutation to prove this can fail: drop `name` from the direct start's inputs.
  it('exactly the name, after the app\'s options; no variable', async () => {
    h.settings = {}
    _setProfileReadingForTest({ changes: [], startedPath: '', fingerprint: 'f', at: Date.now() })
    spawnPty(fakeWin, SID, { cols: 100, rows: 30, cwd: tmp, configLabel: NAME, extraArgs: '--verbose' } as never)
    await tick(450)
    expect(h.spawns).toHaveLength(1)
    expect(h.spawns[0].file).toBe(NATIVE)
    const got = crtArgs(h.spawns[0].args as string)
    expect(got.slice(-3)).toEqual(['--name', cleanSessionName(NAME), '--verbose'])
    expect(got.indexOf('--settings')).toBeLessThan(got.indexOf('--name'))
    expect(Object.keys(h.spawns[0].opts.env).some((k) => k.toUpperCase() === SESSION_NAME_ENV)).toBe(false)
    expect(h.lines).toEqual([])
  })
})
