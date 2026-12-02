/**
 * 2.1.3-beta.25 plan phase 2 (aicc_planning#481): Codex's launch of a session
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
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from 'fs'
import { join, basename, dirname } from 'path'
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
import { codexRemoteLaunch, codexRemoteArgs, codexRemoteConversation, codexRemoteProgram, CODEX_REMOTE_HOOK_KEEP, CODEX_REMOTE_LAUNCH_FILE } from '../../../../src/main/providers/codex/remote-launch'
import { helperHookCommandFromEnv } from '../../../../src/main/hooks/helper-hook-commands'
import { HOOK_MODE_ENV } from '../../../../src/main/session-helper/protocol'
import { __markScriptFoldersCheckedForTests, __resetScriptFoldersForTests } from '../../../../src/main/script-folders'
import type { RemoteHelperCommands, RemoteHostFile, RemoteLaunchMachine, RemoteLaunchOptions } from '../../../../src/main/providers/types'
import type { CodexOptions } from '../../../../src/shared/types'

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
  const out = new CodexProvider().buildSpawnCommand({ sessionId, realmLaunch, codexOptions: co, codexHooks: { hookFile: join(tmpdir(), 'codex-hooks', 'ccc-codex-hook-abc', 'hook.json') } })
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

  it('a tool group switched off in the app\'s settings is not approved on an Unrestricted launch there either', () => {
    const args = codexRemoteArgs(opts({ permissionsPreset: 'unrestricted' }, { settings: { conductorTools: { vision: false } } }), HELPER)
    expect(args.some((a) => a.startsWith('mcp_servers.conductor.tools.vision_'))).toBe(false)
    expect(args).toContain('mcp_servers.conductor.tools.canvas_render.approval_mode=approve')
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
})

describe('the hooks: the helper\'s hook mode, one command for every tab', () => {
  it('runs the hook mode by the helper\'s path alone, its store and session in the variables, for Codex\'s six events', () => {
    const l = codexRemoteLaunch.launch(opts({ permissionsPreset: 'standard' }), MACHINE, HELPER, [])
    const hookEntries = l.args.filter((a) => a.startsWith('hooks.'))
    expect(hookEntries).toHaveLength(CODEX_HOOK_EVENTS.length)
    expect(hookEntries[0]).toBe(`hooks.SessionStart=[{hooks=[{type='command',command="'${HELPER.helperPath}' hook",timeout=10,async=true}]}]`)
    // Plan phase 3: and the switch that has the hook mode post the status from Codex's session file.
    expect(l.env).toEqual({ [HOOK_MODE_ENV.store]: HELPER.store, [HOOK_MODE_ENV.session]: SID, AICC_HELPER_STATUS_FROM: 'codex-session-file' })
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

describe('the session\'s one file on the host: the helper commands its CLI runs', () => {
  // A Check keeps an earlier helper copy only while a kept session's folder
  // names it (remote-helper/scripts.ts SWEEP_EARLIER_HELPERS); a Codex CLI
  // names the helper on its command line alone, so its folder says so too.
  it('names the hook command and the relay by the helper copy\'s path, and nothing of this computer', () => {
    const l = codexRemoteLaunch.launch(opts({ permissionsPreset: 'standard' }), MACHINE, HELPER, [])
    expect(l.files.map((f) => f.name)).toEqual([CODEX_REMOTE_LAUNCH_FILE])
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

  it('a reconnect with none known continues the newest there; a new tab starts fresh; an id of another shape is never put on the line', () => {
    const fresh = codexRemoteArgs(opts(co), HELPER)
    expect(codexRemoteArgs(opts(co, { reconnect: true }), HELPER)).toEqual(['resume', '--last', ...fresh])
    expect(codexRemoteArgs(opts(co, { conversation: '--last; rm -rf ~' }), HELPER)).toEqual(fresh)
    expect(codexRemoteArgs(opts(co, { conversation: '../x', reconnect: true }), HELPER)).toEqual(['resume', '--last', ...fresh])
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

describe('no account on the machine yet (phase 4)', () => {
  it('runs on the machine\'s own sign-in; a launch on an account\'s folder or a sign-in is refused, never run on the machine\'s own', () => {
    const l = codexRemoteLaunch.launch(opts({ permissionsPreset: 'standard' }), MACHINE, HELPER, [])
    expect(Object.keys(l.env).some((k) => k.toUpperCase() === 'CODEX_HOME')).toBe(false)
    expect(codexRemoteLaunch.accounts).toBeUndefined()
    expect(() => codexRemoteLaunch.launch(opts({ permissionsPreset: 'standard' }, { configDir: '/home/dev/.aicc/accounts/p1' }), MACHINE, HELPER, [])).toThrow(new Error("Codex accounts do not run on other machines yet; a Codex session there runs on the machine's own Codex sign-in"))
    expect(() => codexRemoteLaunch.launch(opts({ permissionsPreset: 'standard' }, { signIn: {} }), MACHINE, HELPER, [])).toThrow(/do not sign in on other machines yet/)
  })

  it('is helper-only: a Codex session has no usual SSH path', () => {
    expect(codexRemoteLaunch.helperOnly).toBe(true)
    expect(new CodexProvider().remoteLaunch).toBe(codexRemoteLaunch)
  })
})
