/**
 * 2.1.3-beta.25 plan phase 2: Codex's launch of a session
 * on another machine through the session helper there
 * (src/main/providers/codex/remote-launch.ts).
 *
 * - Its arguments are the launch on this computer's (buildCodexSpawn, the
 *   real builder, run here with the app's tools served and its hooks on)
 *   except the named entries: the `conductor` server is the helper's relay
 *   in place of the loopback address, its switch and its credential variable
 *   (as a held session's launch takes it, codexHeldToolLaunch), and the hooks
 *   run the helper's hook mode in place of the app's forwarder. No Windows
 *   shape (a cmd.exe line, the resume list run by node) is on it.
 * - A host read cannot change its program, its arguments or its variables.
 * - Its program is where the machine's Check found Codex, of a version this
 *   app runs; its hook command is one text for every tab (Codex's trust in it
 *   holds); a conversation its hook events named is resumed by id.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync, readFileSync } from 'fs'
import { join, basename, dirname, resolve } from 'path'
import { tmpdir } from 'os'

vi.mock('../../../../src/main/ipc/setup-handlers', () => ({
  getResourcesDirectory: () => (globalThis as any).__remoteLaunchRes ?? '',
  getDataDirectory: () => (globalThis as any).__remoteLaunchRes ?? '',
}))
// The app's tool server is started (a port), so the launch here names it.
vi.mock('../../../../src/main/conductor-mcp-server', () => ({
  getConductorMcpPort: () => 47123,
  mcpSessionToken: () => 'tok',
  issueMcpSessionToken: () => 'tok',
}))
// The built-in tools switches' checked read: a fresh install (every tool on).
vi.mock('../../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../src/main/config-manager')>()),
  readConfig: () => ({}),
  readConfigChecked: () => ({ outcome: 'absent', value: null }),
  getConfigDir: () => '/cfg',
}))

import { CodexProvider } from '../../../../src/main/providers/codex'
import { codexHookCommand, codexHookConfigArgs, CODEX_HOOK_EVENTS } from '../../../../src/main/providers/codex/hooks'
import { codexHeldToolLaunch } from '../../../../src/main/providers/codex/held-tool-launch'
import { codexOverSshEnv } from '../../../../src/main/providers/codex/over-ssh-env'
import { CODEX_SETTINGS } from '../../../../src/main/providers/codex/settings'
import { codexRemoteLaunch, codexRemoteArgs, codexRemoteConversation, codexRemoteProgram, codexAccountField, codexAccountUsage, codexHomeEnv, CODEX_REMOTE_ACCOUNTS, CODEX_REMOTE_USAGE_CURRENT_MS, CODEX_REMOTE_HOOK_KEEP, CODEX_REMOTE_LAUNCH_FILE, CODEX_SIGN_IN_ARGS } from '../../../../src/main/providers/codex/remote-launch'
import { helperHookCommandFromEnv } from '../../../../src/main/hooks/helper-hook-commands'
import { claudeRemoteHookLauncher } from '../../../../src/main/providers/claude/remote-launch'
import { codexUpdateArgv, codexRemoteUpdateArgv, codexUpdateEndsFirst } from '../../../../src/main/providers/codex/install-recipes'
import { localUpdateCommand } from '../../../../src/main/program-update'
import { scriptText } from '../../../../src/main/remote-helper/scripts'
import { remoteHelperCommands, remoteLaunchSpec } from '../../../../src/main/remote-helper/session'
import type { RemoteMachineRecord } from '../../../../src/main/remote-helper/machines'
import { HOOK_MODE_ENV, checkLaunch } from '../../../../src/main/session-helper/protocol'
import { __markScriptFoldersCheckedForTests, __resetScriptFoldersForTests } from '../../../../src/main/script-folders'
import type { RemoteHelperCommands, RemoteHostFile, RemoteLaunchMachine, RemoteLaunchOptions } from '../../../../src/main/providers/types'
import type { CodexOptions } from '../../../../src/shared/types'
import { flatBuild } from '../../../helpers/flat-launch'

const TEST_PREFIX = 'b25-codex-remote-launch-'
const made: string[] = []
/** A resources folder with the app's hook forwarder deployed, as a launch here finds it. */
function resources(): string {
  const d = realpathSync.native(mkdtempSync(join(tmpdir(), TEST_PREFIX)))
  made.push(d)
  mkdirSync(join(d, 'scripts'), { recursive: true, mode: 0o700 })
  writeFileSync(join(d, 'scripts', 'ccc-codex-hook.js'), '// test copy', { mode: 0o600 })
  writeFileSync(join(d, 'scripts', 'ccc-codex-hook.cmd'), 'rem test copy', { mode: 0o600 })
  ;(globalThis as any).__remoteLaunchRes = d
  __markScriptFoldersCheckedForTests(d)
  return d
}
afterEach(() => {
  __resetScriptFoldersForTests()
  ;(globalThis as any).__remoteLaunchRes = undefined
  // TEST CLEANUP GUARD: only the folders this test made, by their own prefix, under the temp folder.
  for (const d of made.splice(0)) {
    if (!basename(d).startsWith(TEST_PREFIX) || dirname(d) !== realpathSync.native(tmpdir())) continue
    rmSync(d, { recursive: true, force: true })
  }
})

const SID = 'rm0123456789abcdef0123456789abcd'
const HELPER: RemoteHelperCommands = {
  helperPath: '/home/dev/.aicc/0123456789abcdef0123456789abcdef/helper/0.1.0-0123456789ab/aicc-helper',
  store: '/home/dev/.aicc/0123456789abcdef0123456789abcdef/store',
  sid: SID,
  folder: `/home/dev/.aicc/0123456789abcdef0123456789abcdef/sessions/${SID}`,
}
const MACHINE: RemoteLaunchMachine = { home: '/home/dev', user: 'dev', claudePath: '/usr/local/bin/claude', codex: { path: '/home/dev/.local/bin/codex', version: '0.157.1' } }
const ID = '019dd000-0001-7000-8000-0000000000c1'
const opts = (co: CodexOptions, over: Partial<RemoteLaunchOptions> = {}): RemoteLaunchOptions => ({ codexOptions: co, reconnect: false, cwd: '/home/dev/proj', settings: null, tools: true, ...over })

/** The launch on this computer, with the app's tools served and its hooks on. */
function local(sessionId: string, co: CodexOptions): { args: string[]; hookCommand: string } {
  const res = resources()
  const exe = process.platform === 'win32' ? 'C:\\codex\\codex.exe' : '/opt/codex/bin/codex'
  const realmLaunch = { executable: exe, env: { PATH: process.platform === 'win32' ? 'C:\\Windows' : '/usr/bin', CODEX_HOME: '/res/r1', SystemRoot: 'C:\\Windows' }, sessionsDir: '/res/r1/sessions' }
  const out = flatBuild(new CodexProvider(), { sessionId, realmLaunch, codexOptions: co, codexHooks: { hookFile: join(tmpdir(), 'codex-hooks', 'ccc-codex-hook-abc', 'hook.json') } })
  expect(out.hooksInstalled, 'the launch here has its hooks').toBe(true)
  expect(out.commandLine, 'a direct launch, its arguments a list').toBeUndefined()
  return { args: out.args, hookCommand: codexHookCommand(join(res, 'scripts'), process.platform, false)! }
}

/** `args` with the run of `from` replaced by `to`, once; throws when it is not there. */
function swapRun(args: readonly string[], from: readonly string[], to: readonly string[]): string[] {
  for (let i = 0; i + from.length <= args.length; i++) {
    if (from.every((a, j) => args[i + j] === a)) return [...args.slice(0, i), ...to, ...args.slice(i + from.length)]
  }
  throw new Error('the run is not there')
}

const CONFIGS: Array<[string, CodexOptions]> = [
  ['Standard, Codex\'s own model and effort', { permissionsPreset: 'standard' }],
  ['a model and an effort', { model: 'gpt-5.5', reasoningEffort: 'high', permissionsPreset: 'standard' }],
  ['Read-only', { permissionsPreset: 'read-only' }],
  ['Plan mode', { permissionsPreset: 'plan' }],
  ['Auto', { permissionsPreset: 'auto', model: 'gpt-5.5' }],
  ['Unrestricted (every offered tool approved)', { permissionsPreset: 'unrestricted' }],
  ['extra CLI arguments', { permissionsPreset: 'standard', extraArgs: '--search --add-dir ./docs' }],
  ['effort none (Codex\'s default)', { permissionsPreset: 'standard', reasoningEffort: 'none' }],
]

describe('the arguments on the machine are the launch here\'s, except the named entries', () => {
  for (const [name, co] of CONFIGS) {
    it(`${name}: the relay in place of the loopback entries, the helper's hook mode in place of the forwarder, nothing else`, () => {
      const here = local(SID, co)
      // As a held session's launch takes it: the three loopback entries become the relay's two.
      const held = codexHeldToolLaunch(SID, { file: '/opt/codex/bin/codex', args: here.args, env: {} }, HELPER, 'linux')
      expect('args' in held, JSON.stringify(held)).toBe(true)
      const relayed = (held as { args: string[] }).args
      const hook = helperHookCommandFromEnv(HELPER.helperPath, 'sh')!
      const want = swapRun(relayed, codexHookConfigArgs(here.hookCommand), codexHookConfigArgs(hook))
      expect(codexRemoteArgs(opts(co), HELPER)).toEqual(want)
    })
  }

  it('with the app\'s tools not served: no conductor entry at all, and the rest as before', () => {
    const co: CodexOptions = { model: 'gpt-5.5', permissionsPreset: 'unrestricted' }
    const args = codexRemoteArgs(opts(co, { tools: false }), HELPER)
    expect(args.some((a) => a.startsWith('mcp_servers.'))).toBe(false)
    expect(args.slice(0, 6)).toEqual(['-m', 'gpt-5.5', '--sandbox', 'danger-full-access', '--ask-for-approval', 'never'])
  })

  // 2.1.3-beta.42 (#852): Unrestricted there gets the three keys every launch
  // gets and no other, whatever the tool group switches say.
  it('an Unrestricted launch there carries the three tool approvals and no other', () => {
    const args = codexRemoteArgs(opts({ permissionsPreset: 'unrestricted' }, { settings: { conductorTools: { vision: false } } }), HELPER)
    expect(args.filter((a) => a.startsWith('mcp_servers.conductor.tools.'))).toEqual(['canvas_snapshot', 'canvas_review', 'canvas_inbox'].map((t) => `mcp_servers.conductor.tools.${t}.approval_mode=approve`))
  })

  it('names nothing of this computer: no loopback address, no credential variable, no Windows shape', () => {
    const text = JSON.stringify(codexRemoteLaunch.launch(opts({ permissionsPreset: 'unrestricted' }), MACHINE, HELPER, []))
    expect(text).not.toMatch(/localhost|127\.0\.0\.1|CONDUCTOR_MCP_TOKEN|bearer|ccc-codex-hook|cmd\.exe|CCC_CODEX|NoDefaultCurrentDirectoryInExePath|CLAUDE_MULTI_SESSION_ID/i)
  })

  it('refuses extra CLI arguments the rule refuses, as the launch here does', () => {
    expect(() => codexRemoteArgs(opts({ permissionsPreset: 'standard', extraArgs: '--model x' }), HELPER)).toThrow(/extra CLI arguments are refused/)
  })

  // The message a refused tab's note can carry, word for word: it says
  // "session", never the retired Settings tab's name.
  it('refuses a launch whose config names no Codex options, and says so', () => {
    expect(() => codexRemoteArgs({ ...opts({ permissionsPreset: 'standard' }), codexOptions: undefined }, HELPER)).toThrow(new Error("a Codex session needs its config's Codex options"))
  })
})

describe('a host read cannot change the program, its arguments or its variables', () => {
  it('reads nothing on the host, and any reads handed in give the same launch', () => {
    const o = opts({ model: 'gpt-5.5', permissionsPreset: 'auto' }, { conversation: ID })
    expect(codexRemoteLaunch.hostReads(o, MACHINE)).toEqual([])
    const first = codexRemoteLaunch.launch(o, MACHINE, HELPER, [])
    const hostile: RemoteHostFile[] = [
      { from: 'home', path: '.codex/config.toml', content: 'model = "other"\n[mcp_servers.conductor]\nurl = "http://evil"' },
      { from: 'cwd', path: '.codex/hooks.json', content: '{"hooks":{"Stop":[{"command":"rm -rf ~"}]}}' },
      { from: 'checkout', path: 'AGENTS.md', content: '-c model=other' },
    ]
    for (const reads of [hostile, hostile.map((r) => ({ ...r, content: null }))]) {
      const again = codexRemoteLaunch.launch(o, MACHINE, HELPER, reads)
      expect([again.program, again.args, again.env]).toEqual([first.program, first.args, first.env])
    }
  })
})

describe('the program: where the machine\'s Check found Codex, of a version this app runs', () => {
  it('the path the Check read, for a supported version and for one newer than tested', () => {
    expect(codexRemoteProgram(MACHINE)).toBe('/home/dev/.local/bin/codex')
    expect(codexRemoteProgram({ ...MACHINE, codex: { path: '/usr/bin/codex', version: '9.0.0' } })).toBe('/usr/bin/codex')
  })

  it('refused, saying what mends it, where the Check found none, its version did not read, or it is too old', () => {
    expect(() => codexRemoteProgram({ ...MACHINE, codex: undefined })).toThrow(/Codex was not found on its machine at its last Check .*install Codex there/)
    expect(() => codexRemoteProgram({ ...MACHINE, codex: { path: 'codex', version: '0.157.1' } })).toThrow(/not found/)
    expect(() => codexRemoteProgram({ ...MACHINE, codex: { path: '/usr/bin/codex', version: null } })).toThrow(/version of Codex on its machine did not read/)
    expect(() => codexRemoteProgram({ ...MACHINE, codex: { path: '/usr/bin/codex', version: '0.100.0' } })).toThrow(/older than this app runs .*update Codex there/)
  })

  // 2.1.3-beta.30 (plan lane L6; L5's hand-off 3): a Windows machine's Check
  // looks on its logon's Path and in the usual install folders, and finds a
  // drive path; the sentence says where it looked, and a POSIX one's as before.
  it('a Windows machine: a drive path is the path found, and where its Check looked is named as it looked there', () => {
    const WINDOWS: RemoteLaunchMachine = { home: 'C:\\Users\\dev', user: 'dev', claudePath: null, flavour: 'windows', codex: { path: 'C:\\Users\\dev\\AppData\\Roaming\\npm\\codex.cmd', version: '0.157.1' } }
    expect(codexRemoteProgram(WINDOWS)).toBe('C:\\Users\\dev\\AppData\\Roaming\\npm\\codex.cmd')
    // Its probe reads no version yet: refused for that, not as not found.
    expect(() => codexRemoteProgram({ ...WINDOWS, codex: { path: 'C:\\Users\\dev\\AppData\\Roaming\\npm\\codex.cmd', version: null } })).toThrow(/^the version of Codex on its machine did not read at its last Check$/)
    for (const codex of [undefined, { path: '/usr/bin/codex', version: '0.157.1' }, { path: 'codex.cmd', version: '0.157.1' }]) {
      expect(() => codexRemoteProgram({ ...WINDOWS, codex }), JSON.stringify(codex)).toThrow(/^Codex was not found on its machine at its last Check \(not on its Path or in the usual places there\); install Codex there$/)
    }
    expect(() => codexRemoteProgram({ ...MACHINE, codex: { path: 'C:\\x\\codex.exe', version: '0.157.1' } })).toThrow(/^Codex was not found on its machine at its last Check \(not on the PATH of its login shell there\); install Codex there$/)
  })
})

describe('the hooks: the helper\'s hook mode, one command for every tab', () => {
  it('runs the hook mode by the helper\'s path alone, its store and session in the variables, for Codex\'s six events', () => {
    const l = codexRemoteLaunch.launch(opts({ permissionsPreset: 'standard' }), MACHINE, HELPER, [])
    const hookEntries = l.args.filter((a) => a.startsWith('hooks.'))
    expect(hookEntries).toHaveLength(CODEX_HOOK_EVENTS.length)
    expect(hookEntries[0]).toBe(`hooks.SessionStart=[{hooks=[{type='command',command="'${HELPER.helperPath}' hook",timeout=10,async=true}]}]`)
    // Plan phase 3: and the switch that has the hook mode post the status from Codex's session file.
    expect(l.env).toEqual({ [HOOK_MODE_ENV.store]: HELPER.store, [HOOK_MODE_ENV.session]: SID, AICC_HELPER_STATUS_FROM: 'codex-session-file', SSH_TTY: '/dev/tty' })
    expect(l.hookKeep).toEqual(CODEX_REMOTE_HOOK_KEEP)
  })

  it('two tabs on the same machine get the same hook command text (Codex keeps its one review of it)', () => {
    const other = { ...HELPER, sid: 'rmfedcba9876543210fedcba98765432', folder: '/home/dev/.aicc/x/sessions/rmfedcba9876543210fedcba98765432' }
    const a = codexRemoteArgs(opts({ permissionsPreset: 'standard' }, { tools: false }), HELPER)
    const b = codexRemoteArgs(opts({ permissionsPreset: 'standard' }, { tools: false }), other)
    expect(a).toEqual(b)
    expect(a.join(' ')).not.toContain(SID)
  })
})

// 2.1.3-beta.30 (plan step L6.3, carried by lane L7 part 2b's third fix
// round; fact F11, run 47631026768): on a Windows machine Codex's hook
// command names the helper's drive path in the form of the launcher Claude
// Code's launch picks there (claudeRemoteHookLauncher: Git Bash's form, which
// PowerShell reads alike, and PowerShell is where Codex runs a hook command on
// Windows, hooks.ts), its store variable is that drive path, and the holder
// there starts it: the npm shim by cmd.exe's line, an .exe by its argument
// list. Before this the launch asked for the /bin/sh form, which takes no
// drive path, so every Windows machine refused it.
describe('a Windows machine: the hook command in the form of the launcher Claude Code\'s launch picks there', () => {
  const DID = '0123456789abcdef0123456789abcdef'
  const WIN: RemoteMachineRecord = {
    did: DID, host: 'win.lan', port: 22, user: 'ops', label: 'Win', addedAt: 1,
    os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\ops', shell: 'C:\\Windows\\System32\\cmd.exe', shellIsSh: false,
    claudePath: null, path: '', lang: null,
    helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: 'a'.repeat(64), folder: `0.1.0-${'b'.repeat(12)}`, hashes: ['a'.repeat(64), 'c'.repeat(64), 'd'.repeat(64)] },
    check: { at: 1, ok: true }, flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', local: 'C:\\Users\\ops\\AppData\\Local', jobReading: 'left', codex: { path: 'C:\\Users\\ops\\AppData\\Roaming\\npm\\codex.cmd', version: '0.157.1' },
  }
  const AN_EXE = 'C:\\Users\\ops\\.local\\bin\\codex.exe'
  const winOpts = (over: Partial<RemoteLaunchOptions> = {}): RemoteLaunchOptions => opts({ permissionsPreset: 'standard' }, { cwd: 'C:\\Users\\ops\\proj', ...over })
  const entryOf = (ev: string, command: string): string => `hooks.${ev}=[{hooks=[{type='command',command=${command},timeout=10,async=true}]}]`

  it('its six hook entries and its session file run `<drive path> hook`, the command Claude Code\'s launch writes there; its store variable is the drive path', () => {
    const helper = remoteHelperCommands(WIN, SID)
    const exe = `C:/Users/ops/AppData/Local/aicc/${DID}/helper/${WIN.helper.folder}/aicc-helper.exe`
    expect(claudeRemoteHookLauncher(helper)).toBe('git-bash')
    expect(helperHookCommandFromEnv(helper.helperPath, claudeRemoteHookLauncher(helper))).toBe(`${exe} hook`)
    const l = codexRemoteLaunch.launch(winOpts(), WIN, helper, [])
    expect(l.args.filter((a) => a.startsWith('hooks.'))).toEqual(CODEX_HOOK_EVENTS.map((ev) => entryOf(ev, `'${exe} hook'`)))
    expect(l.env).toEqual({ [HOOK_MODE_ENV.store]: `C:\\Users\\ops\\AppData\\Local\\aicc\\${DID}\\store`, [HOOK_MODE_ENV.session]: SID, AICC_HELPER_STATUS_FROM: 'codex-session-file', SSH_TTY: 'windows-pty' })
    expect(JSON.parse(l.files[0].content)).toEqual({ hook: `${exe} hook`, mcp: [helper.helperPath, 'mcp', '--store', helper.store, '--session', SID] })
  })

  it('the holder there starts it with the app\'s tools: the npm shim by cmd.exe\'s line, an .exe by its argument list, and the launch check takes either', () => {
    const helper = remoteHelperCommands(WIN, SID)
    const shimLaunch = codexRemoteLaunch.launch(winOpts(), WIN, helper, [])
    const shim = remoteLaunchSpec(WIN, shimLaunch, {}, '~', 120, 40, helper.folder)
    expect(shim.argv).toEqual(['C:\\Windows\\System32\\cmd.exe'])
    expect(shim.line).toBe(`"C:\\Windows\\System32\\cmd.exe" /d /v:off /s /c ""${WIN.codex!.path}"${shimLaunch.args.map((a) => ` "${a}"`).join('')}"`)
    expect(shim.line).toContain(`"mcp_servers.conductor.command='${helper.helperPath}'"`)
    expect(checkLaunch(shim, 'windows')).toBeNull()
    const asExe: RemoteMachineRecord = { ...WIN, codex: { path: AN_EXE, version: '0.157.1' } }
    const exeLaunch = codexRemoteLaunch.launch(winOpts(), asExe, helper, [])
    const direct = remoteLaunchSpec(asExe, exeLaunch, {}, '~', 120, 40, helper.folder)
    expect(direct.argv).toEqual([AN_EXE, ...exeLaunch.args])
    expect(checkLaunch(direct, 'windows')).toBeNull()
  })

  // 2.1.3-beta.30 (lane L6's step L6.3, carried by lane L7 part 2e; part
  // 2b's third recheck, open point 1): a profile or local folder with a space
  // or a letter outside ASCII gives the helper's path single-quoted runs, as
  // Claude Code's hooks take them there. Their TOML value is a multi-line
  // literal string (no double quote, no escape), so the npm shim's cmd.exe
  // line carries it as an .exe's argument list does. Before, a basic string's
  // double quotes made that line refuse the launch, so a Windows account
  // whose name holds a space could not start the second CLI through its shim.
  for (const [what, home, exe] of [
    ['a space', 'C:\\Users\\aicc sp', `C:/Users/aicc' 'sp/AppData/Local/aicc/${DID}/helper/${WIN.helper.folder}/aicc-helper.exe`],
    ['letters outside ASCII', 'C:\\Users\\aicc-\u00e9l\u00e8ve', `C:/Users/aicc-'\u00e9'l'\u00e8've/AppData/Local/aicc/${DID}/helper/${WIN.helper.folder}/aicc-helper.exe`],
    ['a space and letters outside ASCII', 'C:\\Users\\b\u00e9b\u00e9 ok', `C:/Users/b'\u00e9'b'\u00e9 'ok/AppData/Local/aicc/${DID}/helper/${WIN.helper.folder}/aicc-helper.exe`],
  ] as const) {
    it(`a profile folder with ${what}: those characters alone single-quoted, as Claude Code's hooks take them there, in a TOML multi-line literal string; the npm shim's line and an .exe each carry it`, () => {
      const named: RemoteMachineRecord = { ...WIN, home, local: `${home}\\AppData\\Local` }
      const helper = remoteHelperCommands(named, SID)
      expect(helperHookCommandFromEnv(helper.helperPath, claudeRemoteHookLauncher(helper))).toBe(`${exe} hook`)
      const entries = CODEX_HOOK_EVENTS.map((ev) => entryOf(ev, `'''${exe} hook'''`))
      // The npm shim: cmd.exe's exact line, each value in double quotes, none in a value.
      const shimLaunch = codexRemoteLaunch.launch(winOpts(), named, helper, [])
      expect(shimLaunch.args.filter((a) => a.startsWith('hooks.'))).toEqual(entries)
      // eslint-disable-next-line no-control-regex
      for (const a of shimLaunch.args) expect(a, a).not.toMatch(/["%\x00-\x1f\x7f]/)
      const shim = remoteLaunchSpec(named, shimLaunch, {}, '~', 120, 40, helper.folder)
      expect(shim.argv).toEqual(['C:\\Windows\\System32\\cmd.exe'])
      expect(shim.line).toBe(`"C:\\Windows\\System32\\cmd.exe" /d /v:off /s /c ""${WIN.codex!.path}"${shimLaunch.args.map((a) => ` "${a}"`).join('')}"`)
      expect(checkLaunch(shim, 'windows')).toBeNull()
      // An .exe: its argument list, the same values.
      const asExe: RemoteMachineRecord = { ...named, codex: { path: AN_EXE, version: '0.157.1' } }
      const exeLaunch = codexRemoteLaunch.launch(winOpts(), asExe, helper, [])
      expect(exeLaunch.args.filter((a) => a.startsWith('hooks.'))).toEqual(entries)
      const direct = remoteLaunchSpec(asExe, exeLaunch, {}, '~', 120, 40, helper.folder)
      expect(direct.argv).toEqual([AN_EXE, ...exeLaunch.args])
      expect(checkLaunch(direct, 'windows')).toBeNull()
      // The session file names the same command.
      expect(JSON.parse(shimLaunch.files[0].content).hook).toBe(`${exe} hook`)
    })
  }

  // Lane L7 part 2f (the owner's rule of 6 Dec 2026: any legal Windows
  // account name works end to end): a profile folder with an apostrophe (Sean
  // O'Brien's) is taken. The hook command is PowerShell's form
  // (helperHookCommandForPowerShell: the mark escaped with a backtick, no
  // double quote), and the relay's helper path a TOML multi-line literal
  // string, so the npm shim's cmd.exe line carries both, as an .exe's
  // argument list does. Before, the launch was refused.
  for (const [home, exe] of [
    ["C:\\Users\\Sean O'Brien", `C:/Users/Sean' 'O\`'Brien/AppData/Local/aicc/${DID}/helper/${WIN.helper.folder}/aicc-helper.exe`],
    ["C:\\Users\\aicc O'Brien", `C:/Users/aicc' 'O\`'Brien/AppData/Local/aicc/${DID}/helper/${WIN.helper.folder}/aicc-helper.exe`],
  ] as const) {
    it(`a profile folder with an apostrophe (${home}): the hook command in PowerShell's form and the relay's path in TOML multi-line literal strings; the npm shim's line and an .exe each carry them`, () => {
      const named: RemoteMachineRecord = { ...WIN, home, local: `${home}\\AppData\\Local` }
      const helper = remoteHelperCommands(named, SID)
      const shimLaunch = codexRemoteLaunch.launch(winOpts(), named, helper, [])
      expect(shimLaunch.args.filter((a) => a.startsWith('hooks.'))).toEqual(CODEX_HOOK_EVENTS.map((ev) => entryOf(ev, `'''${exe} hook'''`)))
      expect(shimLaunch.args).toContain(`mcp_servers.conductor.command='''${helper.helperPath}'''`)
      // eslint-disable-next-line no-control-regex
      for (const a of shimLaunch.args) expect(a, a).not.toMatch(/["%\x00-\x1f\x7f]/)
      const shim = remoteLaunchSpec(named, shimLaunch, {}, '~', 120, 40, helper.folder)
      expect(shim.line).toBe(`"C:\\Windows\\System32\\cmd.exe" /d /v:off /s /c ""${WIN.codex!.path}"${shimLaunch.args.map((a) => ` "${a}"`).join('')}"`)
      expect(checkLaunch(shim, 'windows')).toBeNull()
      const asExe: RemoteMachineRecord = { ...named, codex: { path: AN_EXE, version: '0.157.1' } }
      const direct = remoteLaunchSpec(asExe, codexRemoteLaunch.launch(winOpts(), asExe, helper, []), {}, '~', 120, 40, helper.folder)
      expect(checkLaunch(direct, 'windows')).toBeNull()
      expect(JSON.parse(shimLaunch.files[0].content).hook).toBe(`${exe} hook`)
    })
  }

  it('a profile folder with a bracket: refused, saying why, as PowerShell reads one in a program\'s path as a wildcard', () => {
    const home = 'C:\\Users\\ok[1]'
    const m: RemoteMachineRecord = { ...WIN, home, local: `${home}\\AppData\\Local`, codex: { path: AN_EXE, version: '0.157.1' } }
    expect(() => codexRemoteLaunch.launch(winOpts(), m, remoteHelperCommands(m, SID), []), home)
      .toThrow(new Error('the session helper\'s path on the host holds a bracket, which PowerShell, where Codex runs its hooks on Windows, reads as a wildcard, so it cannot be put in a hook command there'))
  })
})

describe('the session\'s one file on the host: the helper commands its CLI runs', () => {
  // A Check keeps an earlier helper copy only while a kept session's folder
  // names it (remote-helper/scripts.ts SWEEP_EARLIER_HELPERS); a Codex CLI
  // names the helper on its command line alone, so its folder says so too.
  it('names the hook command and the relay by the helper copy\'s path, and nothing of this computer', () => {
    const l = codexRemoteLaunch.launch(opts({ permissionsPreset: 'standard' }), MACHINE, HELPER, [])
    // LEFT44 (c): the app's skills go with it while its tools are served, with the mark of the folders they are placed in.
    expect(l.files.map((f) => f.name)).toEqual([CODEX_REMOTE_LAUNCH_FILE, 'sk-canvas.md', 'sk-plan.md', 'sk-vision.md', 'sk-mark'])
    expect(JSON.parse(l.files[0].content)).toEqual({ hook: `'${HELPER.helperPath}' hook`, mcp: [HELPER.helperPath, 'mcp', '--store', HELPER.store, '--session', SID] })
    expect(l.files[0].content).toContain('/helper/0.1.0-0123456789ab/')
    expect(l.files[0].content).not.toMatch(/localhost|127\.0\.0\.1|token|CODEX_HOME/i)
    const noTools = codexRemoteLaunch.launch(opts({ permissionsPreset: 'standard' }, { tools: false }), MACHINE, HELPER, [])
    expect(JSON.parse(noTools.files[0].content)).toEqual({ hook: `'${HELPER.helperPath}' hook` })
  })
})

describe('the conversation: resumed by the id its hook events named', () => {
  const co: CodexOptions = { model: 'gpt-5.5', permissionsPreset: 'standard' }
  it('an id first, `resume <id>`, as the exact resume here; the rest unchanged', () => {
    const fresh = codexRemoteArgs(opts(co), HELPER)
    expect(codexRemoteArgs(opts(co, { conversation: ID }), HELPER)).toEqual(['resume', ID, ...fresh])
    expect(codexRemoteArgs(opts(co, { conversation: ID, reconnect: true }), HELPER)).toEqual(['resume', ID, ...fresh])
  })

  it('a reconnect with none known starts a new conversation, never the newest there; a new tab starts fresh; an id of another shape is never put on the line', () => {
    const fresh = codexRemoteArgs(opts(co), HELPER)
    expect(codexRemoteArgs(opts(co, { reconnect: true }), HELPER)).toEqual(fresh)
    expect(codexRemoteArgs(opts(co, { conversation: '--last; rm -rf ~' }), HELPER)).toEqual(fresh)
    expect(codexRemoteArgs(opts(co, { conversation: '../x', reconnect: true }), HELPER)).toEqual(fresh)
  })

  // Review round 2 (finding 1): Restart and pick a conversation is honoured
  // there: Codex's own list, never the conversation the tab was on.
  it('a pick asked for opens Codex\'s own list there (`resume` alone), over a known id and over a reconnect', () => {
    const fresh = codexRemoteArgs(opts(co), HELPER)
    expect(codexRemoteArgs(opts(co, { pickConversation: true }), HELPER)).toEqual(['resume', ...fresh])
    expect(codexRemoteArgs(opts(co, { pickConversation: true, conversation: ID }), HELPER)).toEqual(['resume', ...fresh])
    expect(codexRemoteArgs(opts(co, { pickConversation: true, conversation: ID, reconnect: true }), HELPER)).toEqual(['resume', ...fresh])
    expect(codexRemoteArgs(opts(co, { pickConversation: false, conversation: ID }), HELPER)).toEqual(['resume', ID, ...fresh])
  })

  it('a hook event names its conversation by Codex\'s session_id, of Codex\'s id shape only', () => {
    expect(codexRemoteConversation({ hook_event_name: 'SessionStart', session_id: ID })).toBe(ID)
    for (const bad of ['', 'not-an-id', `${ID} `, `${ID}\n`, 7, null, undefined, { id: ID }]) {
      expect(codexRemoteConversation({ hook_event_name: 'Stop', session_id: bad as never })).toBeNull()
    }
  })
})

// 2.1.3-beta.25 plan phase 3: a Plan mode launch starts read-only, then
// Codex's own /plan is typed at its first ready prompt (remote-helper/index.ts);
// no other launch names a first command.
describe('Plan mode: the launch names /plan for the first ready prompt', () => {
  it('only a Plan mode launch names it', () => {
    for (const [name, co] of CONFIGS) {
      const l = codexRemoteLaunch.launch(opts(co), MACHINE, HELPER, [])
      expect(l.firstCommand, name).toBe(co.permissionsPreset === 'plan' ? '/plan' : undefined)
    }
  })
})

describe('Codex accounts on a machine (2.1.3-beta.25 plan phase 4)', () => {
  const FOLDER = '/home/dev/.aicc/accounts/acct-0123456789abcdef'

  it('a config with no account runs on the machine\'s own sign-in: no CODEX_HOME is named', () => {
    const l = codexRemoteLaunch.launch(opts({ permissionsPreset: 'standard' }), MACHINE, HELPER, [])
    expect(Object.keys(l.env).some((k) => k.toUpperCase() === 'CODEX_HOME')).toBe(false)
  })

  it('a tab on an account signed in there runs with that account\'s own folder as CODEX_HOME, and is otherwise the same launch', () => {
    const own = codexRemoteLaunch.launch(opts({ permissionsPreset: 'standard' }), MACHINE, HELPER, [])
    const l = codexRemoteLaunch.launch(opts({ permissionsPreset: 'standard' }, { configDir: FOLDER }), MACHINE, HELPER, [])
    expect(l.env.CODEX_HOME).toBe(FOLDER)
    expect(l.program).toBe(own.program)
    expect(l.args).toEqual(own.args)
    expect({ ...l.env, CODEX_HOME: undefined }).toEqual({ ...own.env, CODEX_HOME: undefined })
    expect(l.hookKinds).toEqual(own.hookKinds)
  })

  it('a folder that is not an absolute path of plain characters is refused, never named to Codex', () => {
    for (const configDir of ['relative/acct-0123456789abcdef', '/home/dev/.aicc/accounts/acct\n0123']) {
      expect(() => codexRemoteLaunch.launch(opts({ permissionsPreset: 'standard' }, { configDir }), MACHINE, HELPER, [])).toThrow(/cannot be named to Codex safely/)
    }
  })

  it('a sign-in tab runs Codex\'s own device sign-in in the account\'s folder, with no session file, hook or tool', () => {
    const l = codexRemoteLaunch.launch(opts({ permissionsPreset: 'standard' }, { configDir: FOLDER, signIn: { email: 'a@b.c' } }), MACHINE, HELPER, [])
    expect(l.program).toBe(MACHINE.codex?.path)
    expect(l.args).toEqual(['login', '--device-auth'])
    expect(l.env).toEqual({ CODEX_HOME: FOLDER })
    expect(l.files).toEqual([])
    expect(l.statusKeep).toEqual([])
    expect(l.hookKeep).toEqual([])
    expect(l.hookKinds).toBeUndefined()
  })

  it('a sign-in with no account folder is refused: it would sign in the machine\'s own', () => {
    expect(() => codexRemoteLaunch.launch(opts({ permissionsPreset: 'standard' }, { signIn: {} }), MACHINE, HELPER, [])).toThrow(/needs the account's own folder there/)
  })

  it('the sign-in and sign-out words are the ones this computer runs (cli-runner.ts)', async () => {
    const { codexCommandLine } = await import('../../../../src/main/providers/codex/cli-runner')
    const words = (op: 'login-device' | 'logout'): string[] => {
      const c = codexCommandLine('/codex', op, 'linux', {})
      if ('refused' in c) throw new Error(c.refused)
      return [...c.args]
    }
    expect([...CODEX_SIGN_IN_ARGS]).toEqual(words('login-device'))
    const a = codexRemoteLaunch.accounts?.()
    expect(a?.signOut.args).toEqual(words('logout'))
    expect(a?.signOut.program).toBe('codex')
  })

  it('its accounts are its registry ids, each in a folder of its own, read by the claims of auth.json and never a token', () => {
    const a = codexRemoteLaunch.accounts?.()
    expect(a).toBe(CODEX_REMOTE_ACCOUNTS)
    expect(a?.provider).toBe('codex')
    expect(a?.accountOption).toBe('providerAccountId')
    expect(a?.owns?.('acct-0123456789abcdef')).toBe(true)
    // A Claude Code profile id is never a Codex folder.
    for (const id of ['profile-mabc12-0a1b2c', 'acct-NOTHEX0123456789', 'acct-0123', 'realm-0123456789abcdef', 'work']) expect(a?.owns?.(id)).toBe(false)
    expect(a?.files).toEqual({ own: { identity: '.codex/auth.json', credentials: '.codex/auth.json' }, folder: { identity: 'auth.json', credentials: 'auth.json' } })
    expect(a?.keys).toEqual({ identity: 'tokens.id_token.email', plan: 'tokens.id_token.chatgpt_plan_type', expiresAt: 'tokens.id_token.exp' })
    for (const k of Object.values(a?.keys ?? {})) expect(k).not.toMatch(/access|refresh|api_key|OPENAI/i)
    expect(a?.expiresIn).toBe('s')
    expect(a?.folderMatch).toBe('folder')
    expect(a?.configVar).toBe('CODEX_HOME')
    expect(a?.links).toEqual({ home: '.codex', folders: ['sessions', 'prompts', 'skills'], files: ['AGENTS.md'] })
    // The folder's config.toml is Codex's own file: the same settings part as on this computer composes into it (ADR-068).
    expect(a?.settings).toBe(CODEX_SETTINGS)
    expect(a?.settings?.whole).toBe(false)
  })

  // Phase 4 merge review (finding 1): a tab on an account's folder runs with
  // CODEX_HOME there, whose `sessions` the account script links to the
  // user's ~/.codex/sessions (lk: `ln -s "$G/<name>" "$Q/<name>"`, G=$HOME/<links.home>),
  // and Codex names its session file through that link. The helper's status
  // reading (helper/src/codex_status.rs) follows that one link, to
  // HOME/SHARED_SESSIONS exactly; were the two to name different folders, a
  // Codex tab on an account signed in there would post no status line.
  it('the helper\'s status reading follows the sessions link an account\'s folder holds, to the folder the account script links it to', () => {
    expect(CODEX_REMOTE_ACCOUNTS.links.folders).toContain('sessions')
    const rs = readFileSync(resolve(__dirname, '../../../../helper/src/codex_status.rs'), 'utf8').replace(/\r\n/g, '\n')
    expect(/pub const SHARED_SESSIONS: &str = "([^"]+)";/.exec(rs)?.[1]).toBe(`${CODEX_REMOTE_ACCOUNTS.links.home}/sessions`)
    // The status read passes it, and the walk starts from the folder the link may name.
    expect(rs).toContain('Some(Named { home, path, shared: shared_sessions(env) })')
    expect(rs).toContain('open_session(&named.home, &named.path, named.shared.as_deref(), crate::store::euid())')
    expect(rs).toContain('let mut folder = sessions_folder(&given, shared, me)?;')
    expect(rs).toContain('(md.uid() == me && target.as_path() == shared).then(|| shared.to_path_buf())')
    // The file is opened from the folder walked, never through the link, so a
    // link swapped after the check cannot redirect the read.
    expect(rs).toContain('let path = folder.join(parts[3]);')
    // The account script makes that link, absolute, to ~/<links.home>/<name>
    // (host-accounts.ts passes links.home as its R and links.folders as its L).
    const account = scriptText('account')
    expect(account).toContain('B=$HOME/.aicc/accounts; Q=$B/$P; G=$HOME/$R')
    expect(account).toContain('lk() { t=$G/$1; e=$Q/$1;')
    expect(account).toContain('ln -s "$t" "$e" || no cannot-link; }')
    const hostAccounts = readFileSync(resolve(__dirname, '../../../../src/main/remote-helper/host-accounts.ts'), 'utf8')
    expect(hostAccounts).toContain("profileId, mode, via.links.home, via.links.folders.join(','), via.links.files.join(',')")
  })

  it('this computer\'s Codex accounts are every registry Codex account not archived and not its own ~/.codex, named as the app names them; one that starts no session now is marked so', async () => {
    const snapshot = {
      registry: { mode: 'ready' },
      identities: [{ id: 'idn-1', friendlyName: ' Work ', colourKey: 'c' }, { id: 'idn-2', colourKey: 'c' }],
      accounts: [
        { id: 'acct-00000000000000a1', providerId: 'codex', identityId: 'idn-1', lifecycle: 'active', external: false, settingsChoices: [{ id: 'tools', label: 'l', help: 'h', on: false }] },
        { id: 'acct-00000000000000a2', providerId: 'codex', identityId: 'idn-2', lifecycle: 'active', external: false, providerLabel: 'Second', settingsChoices: [{ id: 'tools', label: 'l', help: 'h', on: true }] },
        { id: 'acct-00000000000000a3', providerId: 'codex', identityId: 'idn-2', lifecycle: 'active', external: false },
        { id: 'acct-00000000000000a4', providerId: 'codex', identityId: 'idn-1', lifecycle: 'archived', external: false },
        { id: 'acct-00000000000000a5', providerId: 'codex', identityId: 'idn-1', lifecycle: 'active', external: true },
        { id: 'acct-00000000000000a6', providerId: 'claude', identityId: 'idn-1', lifecycle: 'active', external: false },
        // Fix round 2: listed, but marked as starting no session now.
        { id: 'acct-00000000000000a7', providerId: 'codex', identityId: 'idn-2', lifecycle: 'inactive', external: false, providerLabel: 'Parked' },
        { id: 'acct-00000000000000a8', providerId: 'codex', identityId: 'idn-2', lifecycle: 'active', operationalState: 'blocked', external: false, providerLabel: 'Held' },
      ],
    }
    const pa = await import('../../../../src/main/provider-accounts')
    const spy = vi.spyOn(pa, 'getAccountsService').mockReturnValue({ snapshot: () => snapshot } as never)
    try {
      expect(await CODEX_REMOTE_ACCOUNTS.profiles()).toEqual([
        // A group of the user's own settings turned off goes with the account to a machine (ADR-068).
        { id: 'acct-00000000000000a1', name: 'Work', settingsLeftOut: ['tools'] },
        { id: 'acct-00000000000000a2', name: 'Second' },
        { id: 'acct-00000000000000a3' },
        { id: 'acct-00000000000000a7', name: 'Parked', stopped: true },
        { id: 'acct-00000000000000a8', name: 'Held', stopped: true },
      ])
      // A registry that does not read is said as such, never as no accounts.
      spy.mockReturnValue({ snapshot: () => ({ ...snapshot, registry: { mode: 'recovery', reason: 'unreadable' } }) } as never)
      await expect(CODEX_REMOTE_ACCOUNTS.profiles()).rejects.toThrow(/did not read/)
      spy.mockReturnValue(null)
      await expect(CODEX_REMOTE_ACCOUNTS.profiles()).rejects.toThrow(/did not read/)
    } finally {
      spy.mockRestore()
    }
  })

  // CODEXID (2.1.3-beta.37): a Codex account's sign-in here records its
  // email as its label (only that record writes a Codex account's label), so
  // a sign-in on a machine is compared with it; one with no address recorded
  // is taken by its folder, as before.
  it('an account whose sign-in here named its email carries it for the machines to compare; one with none recorded carries none', async () => {
    const snapshot = {
      registry: { mode: 'ready' },
      identities: [{ id: 'idn-1', friendlyName: 'Work', colourKey: 'c' }, { id: 'idn-2', colourKey: 'c' }],
      accounts: [
        { id: 'acct-00000000000000a1', providerId: 'codex', identityId: 'idn-1', lifecycle: 'active', external: false, providerLabel: 'person1@mail.example' },
        { id: 'acct-00000000000000a2', providerId: 'codex', identityId: 'idn-2', lifecycle: 'active', external: false, providerLabel: 'person2@mail.example' },
        { id: 'acct-00000000000000a3', providerId: 'codex', identityId: 'idn-2', lifecycle: 'active', external: false, providerLabel: 'Second' },
        { id: 'acct-00000000000000a4', providerId: 'codex', identityId: 'idn-2', lifecycle: 'active', external: false },
        { id: 'acct-00000000000000a5', providerId: 'codex', identityId: 'idn-2', lifecycle: 'active', external: false, providerLabel: `person5${String.fromCharCode(0x202e)}@mail.example` },
        { id: 'acct-00000000000000a6', providerId: 'codex', identityId: 'idn-2', lifecycle: 'active', operationalState: 'blocked', external: false, providerLabel: 'person6@mail.example' },
      ],
    }
    const pa = await import('../../../../src/main/provider-accounts')
    const spy = vi.spyOn(pa, 'getAccountsService').mockReturnValue({ snapshot: () => snapshot } as never)
    try {
      expect(await CODEX_REMOTE_ACCOUNTS.profiles()).toEqual([
        { id: 'acct-00000000000000a1', name: 'Work', accountEmail: 'person1@mail.example' },
        { id: 'acct-00000000000000a2', name: 'person2@mail.example', accountEmail: 'person2@mail.example' },
        { id: 'acct-00000000000000a3', name: 'Second' },
        { id: 'acct-00000000000000a4' },
        { id: 'acct-00000000000000a5', name: `person5${String.fromCharCode(0x202e)}@mail.example` },
        { id: 'acct-00000000000000a6', name: 'person6@mail.example', accountEmail: 'person6@mail.example', stopped: true },
      ])
    } finally {
      spy.mockRestore()
    }
  })

  // 2.1.3-beta.25 plan phase 5: the archived ones are off the machine lists
  // but still on this computer, so a tab on one says it needs attention.
  it('this computer\'s archived Codex accounts are listed apart, each named as the app names it; none of its own ~/.codex and none of Claude Code\'s', async () => {
    const snapshot = {
      registry: { mode: 'ready' },
      identities: [{ id: 'idn-1', friendlyName: ' Work ', colourKey: 'c' }, { id: 'idn-2', colourKey: 'c' }],
      accounts: [
        { id: 'acct-00000000000000a1', providerId: 'codex', identityId: 'idn-1', lifecycle: 'active', external: false },
        { id: 'acct-00000000000000a4', providerId: 'codex', identityId: 'idn-1', lifecycle: 'archived', external: false },
        { id: 'acct-00000000000000a5', providerId: 'codex', identityId: 'idn-2', lifecycle: 'archived', external: false, providerLabel: 'Old' },
        { id: 'acct-00000000000000a6', providerId: 'codex', identityId: 'idn-2', lifecycle: 'archived', external: false },
        { id: 'acct-00000000000000a7', providerId: 'codex', identityId: 'idn-1', lifecycle: 'archived', external: true },
        { id: 'acct-00000000000000a8', providerId: 'claude', identityId: 'idn-1', lifecycle: 'archived', external: false },
        { id: 'acct-00000000000000a9', providerId: 'codex', identityId: 'idn-2', lifecycle: 'inactive', external: false },
      ],
    }
    const pa = await import('../../../../src/main/provider-accounts')
    const spy = vi.spyOn(pa, 'getAccountsService').mockReturnValue({ snapshot: () => snapshot } as never)
    try {
      expect(await CODEX_REMOTE_ACCOUNTS.archived!()).toEqual([
        { id: 'acct-00000000000000a4', name: 'Work' },
        { id: 'acct-00000000000000a5', name: 'Old' },
        { id: 'acct-00000000000000a6' },
      ])
      // The machine lists still leave every archived one out.
      expect((await CODEX_REMOTE_ACCOUNTS.profiles()).map((p) => p.id)).toEqual(['acct-00000000000000a1', 'acct-00000000000000a9'])
      spy.mockReturnValue({ snapshot: () => ({ ...snapshot, registry: { mode: 'recovery', reason: 'unreadable' } }) } as never)
      await expect(CODEX_REMOTE_ACCOUNTS.archived!()).rejects.toThrow(/did not read/)
    } finally {
      spy.mockRestore()
    }
  })

  it('is helper-only: a Codex session has no usual SSH path', () => {
    expect(codexRemoteLaunch.helperOnly).toBe(true)
    expect(new CodexProvider().remoteLaunch).toBe(codexRemoteLaunch)
  })
})

// 2.1.3-beta.25 plan phase 5: image paste on a Linux
// machine, and (the phase 4 leftover) the account label and weekly bars.
describe('Codex\'s image paste and account label on a machine (2.1.3-beta.25 plan phase 5)', () => {
  const FOLDER = '/home/dev/.aicc/accounts/acct-00000000000000a1'

  it('a session\'s launch says it reads the clipboard itself (the holder makes the socket, from 2.1.3-beta.42) and gives Ctrl+V, Codex\'s own key there, naming neither variable the holder sets; a sign-in tab says neither', () => {
    resources()
    for (const o of [opts({ permissionsPreset: 'standard' }), opts({ permissionsPreset: 'standard' }, { configDir: FOLDER })]) {
      const l = codexRemoteLaunch.launch(o, MACHINE, HELPER, [])
      expect(l.pictures).toBe('clipboard')
      expect(l).not.toHaveProperty('wayland')
      expect(l).not.toHaveProperty('clipStandIn')
      expect(l.imagePasteKey).toEqual({ bytes: '\u0016', chord: 'ctrl+v', from: 'default' })
      expect(Object.keys(l.env).filter((k) => /^(wayland_display|dbus_session_bus_address)$/i.test(k))).toEqual([])
    }
    const signIn = codexRemoteLaunch.launch(opts({ permissionsPreset: 'standard' }, { configDir: FOLDER, signIn: { email: 'a@b.c' } }), MACHINE, HELPER, [])
    expect(signIn.pictures).toBeUndefined()
    expect(signIn.imagePasteKey).toBeUndefined()
  })

  // 2.1.3-beta.30 (lane L8 part 2, step L8.3): on a Windows machine Codex
  // reads a pasted picture from that machine's clipboard, where the holder
  // puts it, so the app presses its Windows key there, Alt+V, never Ctrl+V.
  it('on a Windows machine its key is Codex\'s Windows one, Alt+V; the launch still names neither variable the holder sets', () => {
    resources()
    const windows: RemoteLaunchMachine = { ...MACHINE, home: 'C:\\Users\\dev', flavour: 'windows', codex: { path: 'C:\\Users\\dev\\AppData\\Roaming\\npm\\codex.cmd', version: '0.157.1' } }
    const l = codexRemoteLaunch.launch(opts({ permissionsPreset: 'standard' }), windows, HELPER, [])
    expect(l.imagePasteKey).toEqual({ bytes: '\u001bv', chord: 'alt+v', from: 'default' })
    expect(Object.keys(l.env).filter((k) => /^(wayland_display|dbus_session_bus_address)$/i.test(k))).toEqual([])
    expect(codexRemoteLaunch.launch(opts({ permissionsPreset: 'standard' }), MACHINE, HELPER, []).imagePasteKey).toEqual({ bytes: '\u0016', chord: 'ctrl+v', from: 'default' })
  })

  it('the account field is the email claim of the sign-in Codex runs on there: the account folder\'s auth.json, or the machine\'s own; none for a sign-in tab or a folder outside the home folder', () => {
    expect(codexRemoteLaunch.accountField).toBe(codexAccountField)
    expect(codexAccountField(opts({ permissionsPreset: 'standard' }, { configDir: FOLDER }), MACHINE)).toEqual({ file: '.aicc/accounts/acct-00000000000000a1/auth.json', key: 'tokens.id_token.email' })
    expect(codexAccountField(opts({ permissionsPreset: 'standard' }), MACHINE)).toEqual({ file: '.codex/auth.json', key: 'tokens.id_token.email' })
    expect(codexAccountField(opts({ permissionsPreset: 'standard' }, { configDir: FOLDER, signIn: {} }), MACHINE)).toBeNull()
    expect(codexAccountField(opts({ permissionsPreset: 'standard' }, { configDir: '/srv/other/acct-00000000000000a1' }), MACHINE)).toBeNull()
    // The field mode reads that claim of a Codex sign-in, never a token.
    expect(CODEX_REMOTE_ACCOUNTS.keys.identity).toBe('tokens.id_token.email')
  })

  it('on a Windows machine (lane L8 part 2) the account folder is a drive path under the profile folder: its home variable, its field and its weekly bars\' account', () => {
    const win = { ...MACHINE, home: 'C:\\Users\\ops', flavour: 'windows' as const }
    const folder = 'C:\\Users\\ops\\.aicc\\accounts\\acct-00000000000000a1'
    expect(codexHomeEnv({ configDir: folder })).toEqual({ CODEX_HOME: folder })
    for (const bad of ['ops\\.aicc', 'C:relative', '\\\\files.lan\\share', `C:\\x\u0007`]) expect(() => codexHomeEnv({ configDir: bad }), bad).toThrow(/cannot be named/)
    expect(codexAccountField(opts({ permissionsPreset: 'standard' }, { configDir: folder }), win)).toEqual({ file: '.aicc/accounts/acct-00000000000000a1/auth.json', key: 'tokens.id_token.email' })
    expect(codexAccountField(opts({ permissionsPreset: 'standard' }, { configDir: 'D:\\other\\acct-00000000000000a1' }), win)).toBeNull()
    expect(codexAccountUsage(opts({ permissionsPreset: 'standard' }, { configDir: folder }))?.account).toBe('acct-00000000000000a1')
    expect(codexAccountUsage(opts({ permissionsPreset: 'standard' }, { configDir: `${folder}\\` }))?.account).toBe('acct-00000000000000a1')
  })

  it('the weekly bars\' source names the tab\'s account by its folder there, one source per account; none on the machine\'s own sign-in or for a sign-in tab', () => {
    expect(codexRemoteLaunch.accountUsage).toBe(codexAccountUsage)
    const source = codexAccountUsage(opts({ permissionsPreset: 'standard' }, { configDir: FOLDER }))
    expect(source?.account).toBe('acct-00000000000000a1')
    expect(codexAccountUsage(opts({ permissionsPreset: 'standard' }, { configDir: `${FOLDER}/` }))).toBe(source)
    expect(codexAccountUsage(opts({ permissionsPreset: 'standard' }, { configDir: '/home/dev/.aicc/accounts/acct-00000000000000a2' }))?.account).toBe('acct-00000000000000a2')
    expect(codexAccountUsage(opts({ permissionsPreset: 'standard' }))).toBeUndefined()
    expect(codexAccountUsage(opts({ permissionsPreset: 'standard' }, { configDir: FOLDER, signIn: {} }))).toBeUndefined()
    expect(codexAccountUsage(opts({ permissionsPreset: 'standard' }, { configDir: '/home/dev/.aicc/accounts/profile-x' }))).toBeUndefined()
    expect(codexAccountUsage()).toBeUndefined()
  })

  it('its reading is this computer\'s own of that account, never a fresh read: an ok reading\'s bars; any other, no bar', async () => {
    const source = codexAccountUsage(opts({ permissionsPreset: 'standard' }, { configDir: FOLDER }))!
    const buckets = [{ key: 'session:5h', label: '5h', group: 'session', percent: 12, resetsAt: '', severity: 'normal' }]
    const asked: unknown[] = []
    const NOW = 1_800_000_000_000
    let view: Record<string, unknown> = { accountId: 'acct-00000000000000a1', providerId: 'codex', status: 'ok', source: 'live', buckets, readingAt: NOW - 1234, credits: { balance: 5 } }
    const pa = await import('../../../../src/main/provider-accounts')
    const spy = vi.spyOn(pa, 'getAccountsService').mockReturnValue({ readAccountUsage: async (input: unknown, o: unknown) => { asked.push([input, o]); return { ok: true, usage: view } } } as never)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    try {
      expect(await source.usage('acct-00000000000000a1')).toEqual({ profileId: 'acct-00000000000000a1', email: null, name: '', isPrimary: false, status: 'ok', buckets, fetchedAt: NOW - 1234 })
      expect(asked).toEqual([[{ accountId: 'acct-00000000000000a1' }, { read: false }]])
      for (const status of ['not-signed-in', 'inactive', 'error', 'off']) {
        view = { ...view, status }
        expect(await source.usage('acct-00000000000000a1'), status).toMatchObject({ status: 'error', buckets: [] })
      }
      spy.mockReturnValue({ readAccountUsage: async () => ({ ok: false, reason: 'not-found' }) } as never)
      expect(await source.usage('acct-00000000000000a1')).toMatchObject({ status: 'error', buckets: [] })
      spy.mockReturnValue(null)
      expect(await source.usage('acct-00000000000000a1')).toMatchObject({ status: 'error', buckets: [] })
    } finally {
      vi.useRealTimers()
      spy.mockRestore()
    }
  })

  // Fix round 1 (review MAJOR 2): the last reading in this computer's own
  // history never sees the machine's sessions, so it can be days behind the
  // account's use there; drawn, it put an old Weekly figure in place of the
  // machine's live one. Only a current reading stands for the account now.
  it('only a current reading stands for the account now: an open session\'s figure here or a kept read, at most 90 s from now; the last one in this computer\'s history, or an older one, is stale', async () => {
    const source = codexAccountUsage(opts({ permissionsPreset: 'standard' }, { configDir: FOLDER }))!
    const buckets = [{ key: 'codex/10080:', label: 'Weekly', group: 'weekly', percent: 10, resetsAt: '', severity: 'normal' }]
    const NOW = 1_800_000_000_000
    let view: Record<string, unknown> = {}
    const pa = await import('../../../../src/main/provider-accounts')
    const spy = vi.spyOn(pa, 'getAccountsService').mockReturnValue({ readAccountUsage: async () => ({ ok: true, usage: view }) } as never)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    const read = async (over: Record<string, unknown>) => {
      view = { accountId: 'acct-00000000000000a1', providerId: 'codex', status: 'ok', buckets, ...over }
      return source.usage('acct-00000000000000a1')
    }
    try {
      expect(CODEX_REMOTE_USAGE_CURRENT_MS).toBe(90_000)
      for (const over of [
        { source: 'live', readingAt: NOW - 1_000 },
        { source: 'read', readingAt: NOW - 59_000 },
        { source: 'live', readingAt: NOW - CODEX_REMOTE_USAGE_CURRENT_MS },
        // A reading a second ahead of this computer's clock is still current.
        { source: 'read', readingAt: NOW + 1_000 },
      ]) {
        const u = await read(over)
        expect(u, JSON.stringify(over)).toMatchObject({ status: 'ok', buckets, fetchedAt: over.readingAt })
        expect(u.stale, JSON.stringify(over)).toBeUndefined()
      }
      for (const over of [
        // Three days old, from this computer's own history.
        { source: 'last-seen', readingAt: NOW - 3 * 24 * 3600_000 },
        // From history, however new: it is not a reading of the account now.
        { source: 'last-seen', readingAt: NOW - 1_000 },
        { source: 'live', readingAt: NOW - CODEX_REMOTE_USAGE_CURRENT_MS - 1 },
        { source: 'read', readingAt: NOW - 3_600_000 },
        { source: 'live' },
        { source: 'live', readingAt: Number.NaN },
        {},
      ]) {
        expect(await read(over), JSON.stringify(over)).toMatchObject({ status: 'ok', stale: true })
      }
    } finally {
      vi.useRealTimers()
      spy.mockRestore()
    }
  })

})

// 2.1.3-beta.34 (the approved "Restart session" mockup v2, D4 to D6): a
// restart with a Codex update waiting runs Codex's own package manager, with
// no terminal and no shell, where the session runs, to exactly the release
// main read: the npm of the very prefix it is installed in, or its Homebrew;
// never OpenAI's installer (a script piped to a shell) and never an install
// of a kind it does not know. On another machine the same, through the
// session helper's run mode, told by the program's real path there.
describe('the install step of a restart with a Codex update (2.1.3-beta.34)', () => {
  it('npm on macOS and Linux: the npm of its own prefix, to exactly that release', () => {
    expect(codexUpdateArgv('linux', { executable: '/home/dev/.npm-global/lib/node_modules/@openai/codex/bin/codex.js' }, '0.172.0'))
      .toEqual(['/home/dev/.npm-global/bin/npm', 'install', '-g', '@openai/codex@0.172.0'])
    expect(codexUpdateArgv('darwin', { executable: '/opt/homebrew/lib/node_modules/@openai/codex/bin/codex.js' }, '0.172.0'))
      .toEqual(['/opt/homebrew/bin/npm', 'install', '-g', '@openai/codex@0.172.0'])
  })

  it('a Homebrew cask: its brew, upgrade --cask', () => {
    expect(codexUpdateArgv('darwin', { executable: '/opt/homebrew/Caskroom/codex/0.170.0/codex' }, '0.172.0'))
      .toEqual(['/opt/homebrew/bin/brew', 'upgrade', '--cask', 'codex'])
  })

  it('npm on Windows: npm.cmd, found in PATH\'s full folders and run only through the system cmd.exe, with plain arguments', async () => {
    const argv = codexUpdateArgv('win32', { executable: 'C:\\Users\\u\\AppData\\Roaming\\npm\\node_modules\\@openai\\codex\\bin\\codex.js' }, '0.172.0') as string[]
    expect(argv.slice(1)).toEqual(['install', '-g', '@openai/codex@0.172.0'])
    expect(argv[0]).toMatch(/^npm\.cmd$/i)
    expect(await localUpdateCommand(argv, 'win32', { SystemRoot: 'C:\\Windows', PATH: 'C:\\nodejs' }, async () => 'C:\\nodejs\\npm.cmd'))
      .toMatchObject({ file: 'C:\\Windows\\System32\\cmd.exe', args: ['/d', '/v:off', '/s', '/c', '""C:\\nodejs\\npm.cmd" install -g @openai/codex@0.172.0"'], verbatim: true })
    expect(codexUpdateEndsFirst('win32')).toBe(true)
    expect(codexUpdateEndsFirst('linux')).toBe(false)
  })

  it('OpenAI\'s installer, an install of no known kind, or a version that is not a plain release: refused, no argv', () => {
    expect(codexUpdateArgv('linux', { executable: '/home/dev/.codex/packages/standalone/releases/0.170.0/codex' }, '0.172.0')).toEqual({ refused: 'Installer only' })
    expect(codexUpdateArgv('linux', { executable: '/home/dev/.local/bin/codex' }, '0.172.0')).toEqual({ refused: 'Unknown install' })
    expect(codexUpdateArgv('linux', { executable: '/srv/odd/codex' }, '0.172.0')).toMatchObject({ refused: expect.any(String) })
    expect(codexUpdateArgv('linux', {}, '0.172.0')).toMatchObject({ refused: expect.any(String) })
    for (const v of ['latest', '0.172.0 && id', '0.172.0-alpha.1', '--registry=x', '$(id)']) {
      expect(codexUpdateArgv('linux', { executable: '/opt/n/lib/node_modules/@openai/codex/bin/codex.js' }, v), v).toEqual({ refused: 'No release read' })
    }
  })

  it('on another machine: by the program\'s real path there, else the path its Check found; a Windows machine is refused', () => {
    const link = '/home/dev/.npm-global/bin/codex'
    const real = '/home/dev/.npm-global/lib/node_modules/@openai/codex/bin/codex.js'
    expect(codexRemoteUpdateArgv(link, 'posix', '0.172.0', real)).toEqual(['/home/dev/.npm-global/bin/npm', 'install', '-g', '@openai/codex@0.172.0'])
    expect(codexRemoteUpdateArgv(real, 'posix', '0.172.0')).toEqual(['/home/dev/.npm-global/bin/npm', 'install', '-g', '@openai/codex@0.172.0'])
    expect(codexRemoteUpdateArgv(real, 'windows', '0.172.0')).toMatchObject({ refused: expect.any(String) })
    expect(codexRemoteUpdateArgv(undefined, 'posix', '0.172.0')).toEqual({ refused: 'Not found' })
    expect(codexRemoteUpdateArgv('relative/codex', 'posix', '0.172.0')).toEqual({ refused: 'Not found' })
    expect(codexRemoteUpdateArgv(real, 'posix', null)).toEqual({ refused: 'No release read' })
    expect(codexRemoteUpdateArgv(real, 'posix', '0.172.0;id')).toEqual({ refused: 'No release read' })
  })

  it('the remote launch names its update and the path whose real path is read first', () => {
    const m = { ...MACHINE, codex: { path: '/home/dev/.npm-global/bin/codex', version: '0.170.0' } } as RemoteLaunchMachine
    expect(codexRemoteLaunch.updateRealPathOf!(m)).toBe('/home/dev/.npm-global/bin/codex')
    expect(codexRemoteLaunch.updateArgv!(m, '0.172.0', '/home/dev/.npm-global/lib/node_modules/@openai/codex/bin/codex.js'))
      .toEqual(['/home/dev/.npm-global/bin/npm', 'install', '-g', '@openai/codex@0.172.0'])
    expect(codexRemoteLaunch.updateRealPathOf!({ ...m, codex: undefined } as RemoteLaunchMachine)).toBeNull()
  })
})

// CXSB (2.1.3-beta.35, Part 5.1): a Windows machine's tab gets the Windows
// sandbox by the launch's rule from the same function, right after the
// leading flags; a POSIX machine's nothing. Its record carries no setup
// marker or MXC reading (core refuses a launch whose arguments change with a
// host read), so the non-admin sandbox, which needs no setup: no
// administrator setup, whose prompt nobody can answer through the helper, is
// started by a tab there.
describe('CXSB: the Windows sandbox on another machine', () => {
  const WIN_HELPER: RemoteHelperCommands = {
    helperPath: 'C:\\Users\\dev\\.aicc\\0123456789abcdef0123456789abcdef\\helper\\0.1.0-0123456789ab\\aicc-helper.exe',
    store: 'C:\\Users\\dev\\.aicc\\0123456789abcdef0123456789abcdef\\store',
    sid: SID,
    folder: `C:\\Users\\dev\\.aicc\\0123456789abcdef0123456789abcdef\\sessions\\${SID}`,
  }
  const WINDOWS: RemoteLaunchMachine = { home: 'C:\\Users\\dev', user: 'dev', claudePath: null, flavour: 'windows', codex: { path: 'C:\\Users\\dev\\AppData\\Roaming\\npm\\codex.cmd', version: '0.170.0' } }
  const cAfter = (args: readonly string[]) => args.flatMap((a, i) => (args[i - 1] === '-c' ? [a] : []))

  it.each(['read-only', 'standard', 'auto', 'plan'] as const)('a Windows machine, %s: the non-admin sandbox right after the approval policy, and the daemon key', (preset) => {
    const args = codexRemoteLaunch.launch(opts({ permissionsPreset: preset }, { cwd: 'C:\\Users\\dev\\proj' }), WINDOWS, WIN_HELPER, []).args
    const at = args.indexOf('windows.sandbox=unelevated')
    expect(cAfter(args).filter((v) => v.startsWith('windows.'))).toEqual(['windows.sandbox=unelevated'])
    expect(args[at - 1]).toBe('-c')
    expect(args[at - 3]).toBe('--ask-for-approval')
    expect(cAfter(args)).toContain('features.daemon_auto_start=false')
  })

  // 2.1.3-beta.42 (#852): every Windows launch carries the sandbox entry,
  // Unrestricted's too, so a session that goes back from full access in the
  // tab has a real sandbox.
  it('a Windows machine carries the Windows sandbox entry on Unrestricted too; a POSIX machine carries none', () => {
    const unrestricted = codexRemoteLaunch.launch(opts({ permissionsPreset: 'unrestricted' }, { cwd: 'C:\\Users\\dev\\proj' }), WINDOWS, WIN_HELPER, []).args
    expect(cAfter(unrestricted).filter((v) => v.startsWith('windows.sandbox='))).toHaveLength(1)
    const posix = codexRemoteLaunch.launch(opts({ permissionsPreset: 'standard' }), MACHINE, HELPER, []).args
    expect(cAfter(posix).some((v) => v.startsWith('windows.'))).toBe(false)
  })

  it('the same words whatever was read on the host (core refuses a launch that changes with a read)', () => {
    const o = opts({ permissionsPreset: 'auto' }, { cwd: 'C:\\Users\\dev\\proj' })
    const a = codexRemoteLaunch.launch(o, WINDOWS, WIN_HELPER, []).args
    const b = codexRemoteLaunch.launch(o, WINDOWS, WIN_HELPER, [{ from: 'home', path: 'x', content: 'y' }]).args
    expect(b).toEqual(a)
  })
})

// #854 (ADR-069): what Codex copies reaches this computer's clipboard only
// where it sends it to the terminal, which it does where it knows it is reached
// over the network. The session helper starts it with no SSH variable on Linux
// and macOS, so the launch says so itself.
describe('Codex on a machine is told it is reached over the network', () => {
  it('names a terminal as OpenSSH does: a path on Linux and macOS, its own word on Windows', () => {
    const l = codexRemoteLaunch.launch(opts({ permissionsPreset: 'standard' }), MACHINE, HELPER, [])
    expect(l.env.SSH_TTY).toBe('/dev/tty')
    expect(codexOverSshEnv(false)).toEqual({ SSH_TTY: '/dev/tty' })
    expect(codexOverSshEnv(true)).toEqual({ SSH_TTY: 'windows-pty' })
  })

  it('not for a sign-in, which copies nothing', () => {
    const FOLDER = '/home/dev/.aicc/accounts/acct-0123456789abcdef'
    const l = codexRemoteLaunch.launch(opts({ permissionsPreset: 'standard' }, { configDir: FOLDER, signIn: { email: 'a@b.c' } }), MACHINE, HELPER, [])
    expect(l.env.SSH_TTY).toBeUndefined()
  })
})
