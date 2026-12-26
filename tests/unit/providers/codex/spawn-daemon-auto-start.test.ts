/**
 * 2.1.3-beta.16, section B1F: an app-launched Codex shows no
 * warning count of the app's making. Each `-c` key the app sets runs Codex
 * without its shared background server (embedded), and from 0.156.0 Codex,
 * while its automatic server start is on (the default from 0.157.0), then also
 * warns about that on its hint row, a row the app's screen reader refused
 * until 2.1.3-beta.17 C7, so nothing was typed into the tab. The launch
 * now carries `-c features.daemon_auto_start=false`
 * (src/main/providers/codex/spawn.ts, codexDaemonAutoStartOffArgs): Codex
 * runs embedded as before, without the warning. These cases read the argv on every route the builder has: direct,
 * the npm launcher's cmd.exe line, Ask Conductor's question on argv, an exact
 * resume, the resume list (picker), and a launch the session helper holds.
 *
 * No process is started. The exact-resume and picker cases make one folder
 * each in the run's temp folder and remove it.
 *
 * 2.1.3-beta.38 (the Codex -c lane): the file also holds the read of every
 * `-c` key the app sets against Codex's own source (Codex 0.175.0 deprecated
 * -c and takes only a frozen legacy list there; CXF38 corrected it from
 * 0.177.0), and the scan of every launch
 * kind's line against the closed list that read leaves (both at the end).
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { CodexOptions } from '../../../../src/shared/types'
import { flatLaunch } from '../../../helpers/flat-launch'

vi.mock('../../../../src/main/ipc/setup-handlers', () => ({
  getResourcesDirectory: () => (globalThis as { __dasResDir?: string }).__dasResDir ?? '',
  getDataDirectory: () => '',
}))
// The picker's node lookup on macOS and Linux, answered without starting anything.
vi.mock('child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('child_process')>()
  return { ...actual, execFile: vi.fn((_f: unknown, a: string[], _o: unknown, cb: (err: Error | null, stdout: string, stderr: string) => void) => { cb(null, String(a[2]).startsWith('which ') ? '/usr/local/bin/node\n' : '__CCC_LOGIN_PATH_BEGIN__/usr/local/bin/node__CCC_LOGIN_PATH_NEXT__/usr/local/bin__CCC_LOGIN_PATH_END__', ''); return { stdin: { end: () => {} } } }), spawn: vi.fn(() => { throw new Error('no real process in this test') }) }
})
// The picker's node lookup on Windows: one fixed node.exe answers as a file.
vi.mock('fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs')>()
  return {
    ...actual,
    statSync: vi.fn((p: unknown, o?: unknown) => {
      if (p === 'C:\\ccc-test-only\\nodejs\\node.exe') return { isFile: () => true } as import('fs').Stats
      return (actual.statSync as (a: unknown, b?: unknown) => import('fs').Stats)(p, o)
    }),
  }
})
vi.mock('../../../../src/main/conductor-mcp-server', () => ({
  getConductorMcpPort: () => (globalThis as { __dasPort?: number }).__dasPort ?? 0,
  issueMcpSessionToken: (sessionId: string) => `tok-${sessionId}`,
}))
vi.mock('../../../../src/main/conductor-tools-switch', () => ({
  readConductorToolSwitches: () => ({ master: true, switches: {} }),
}))
vi.mock('../../../../src/main/config-manager', () => ({ readConfig: () => ({}), readConfigChecked: () => ({ outcome: 'absent', value: null }), getConfigDir: () => '/cfg' }))
vi.mock('../../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const { buildCodexSpawn: buildCodexParts, CODEX_SPAWN_PART, codexDaemonAutoStartOffArgs, CODEX_DAEMON_AUTO_START_OFF, warmNodeExeOnPosix } = await import('../../../../src/main/providers/codex/spawn')
const buildCodexSpawn = flatLaunch(CODEX_SPAWN_PART, buildCodexParts)
const { codexHeldToolLaunch } = await import('../../../../src/main/providers/codex/held-tool-launch')
const { __markScriptFoldersCheckedForTests } = await import('../../../../src/main/script-folders')
await warmNodeExeOnPosix({ platform: 'linux' })

const KEY = 'features.daemon_auto_start=false'
const SID = 'abcdef0123456789abcdef60'
const linuxLaunch = { executable: '/mock/path/codex', env: { PATH: '/usr/bin', CODEX_HOME: '/home/u/.codex' }, sessionsDir: '/home/u/.codex/sessions' }
const winEnv = { SystemRoot: 'C:\\Windows', CODEX_HOME: 'C:\\Users\\u\\.codex' }
const SHIM = 'C:\\Users\\someone\\AppData\\Roaming\\npm\\codex.cmd'
const EXE = 'C:\\Users\\someone\\AppData\\Roaming\\npm\\node_modules\\@openai\\codex\\vendor\\bin\\codex.exe'
/** A launch with one app `-c` (its reasoning effort) and no tool server. */
const EFFORT = { model: 'gpt-5.5', reasoningEffort: 'high', permissionsPreset: 'standard' as const }
/** A launch with no app `-c` at all: no effort, no tool server, no hooks, not Ask. */
const PLAIN = { model: 'gpt-5.5', permissionsPreset: 'standard' as const }

function withWin32<T>(fn: () => T): T {
  const orig = Object.getOwnPropertyDescriptor(process, 'platform')
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
  try { return fn() } finally { if (orig) Object.defineProperty(process, 'platform', orig) }
}
/** The value after each `-c` in a launch's arguments. */
const cValues = (args: readonly string[]): string[] => args.flatMap((a, i) => (args[i - 1] === '-c' ? [a] : []))
/** Where the key's `-c` sits, after checking it is there exactly once. */
function keyAt(args: readonly string[]): number {
  expect(cValues(args).filter((v) => v === KEY)).toHaveLength(1)
  const at = args.indexOf(KEY) - 1
  expect(args[at]).toBe('-c')
  return at
}

beforeEach(() => { (globalThis as { __dasPort?: number }).__dasPort = 0 })
afterEach(() => { delete (globalThis as { __dasPort?: number }).__dasPort })

describe('which launches carry the key (codexDaemonAutoStartOffArgs)', () => {
  it('is the entry Codex reads as daemon_auto_start off', () => {
    expect(CODEX_DAEMON_AUTO_START_OFF).toBe(KEY)
  })

  it.each([
    ['its reasoning effort', 'model_reasoning_effort=high'],
    ['Ask Conductor\'s instruction-file bound', 'project_doc_max_bytes=65536'],
    ['Ask Conductor\'s root markers', 'project_root_markers=[]'],
    ['its tool server', 'mcp_servers.conductor.url=http://localhost:19333/mcp?cccSessionId=s'],
    ['its tool timeout', 'mcp_servers.conductor.tool_timeout_sec=1000.0'],
    ['a tool approval', 'mcp_servers.conductor.tools.canvas_snapshot.approval_mode=approve'],
    ['its hooks', 'hooks.SessionStart=[{hooks=[]}]'],
  ])('one app key that runs Codex embedded (%s) adds it', (_name, entry) => {
    expect(codexDaemonAutoStartOffArgs(['-m', 'gpt-5.5', '-c', entry, '--sandbox', 'read-only'], undefined)).toEqual(['-c', KEY])
  })

  it.each([
    ['no -c at all', ['-m', 'gpt-5.5', '--sandbox', 'read-only', '--ask-for-approval', 'on-request']],
    ['only the fullscreen transcript', ['-c', 'tui.fullscreen_transcript=true']],
    ['only the unstable-features notice', ['-c', 'suppress_unstable_features_warning=true']],
    ['only feature switches', ['-c', 'features.worktrees=true', '-c', 'features.daemon_auto_start=true']],
    ['the tui table', ['-c', 'tui={fullscreen_transcript=true}']],
  ])('a launch Codex may still run with its server (%s) gets nothing', (_name, flags) => {
    expect(codexDaemonAutoStartOffArgs(flags, undefined)).toEqual([])
  })

  it.each(['--strict-config', '--STRICT-CONFIG', '--strict\\-config', '--strict-config=true'])('the user\'s own %s leaves it off (0.153.4 to 0.155.1 refuse an unknown key under it)', (flag) => {
    expect(codexDaemonAutoStartOffArgs(['-c', 'model_reasoning_effort=high'], `--add-dir=/x ${flag}`)).toEqual([])
  })

  it('any other extra arguments keep it', () => {
    expect(codexDaemonAutoStartOffArgs(['-c', 'model_reasoning_effort=high'], '--add-dir=/x --search')).toEqual(['-c', KEY])
    expect(codexDaemonAutoStartOffArgs(['-c', 'model_reasoning_effort=high'], 42)).toEqual(['-c', KEY])
  })
})

// 2.1.3-beta.42: a session of the app runs Codex embedded, never in its shared
// background server. Where no entry of the app's already runs it so, the flag
// says so, from the version that knows it.
describe('a launch with nothing that runs Codex embedded', () => {
  const NONE = ['-m', 'gpt-5.5']

  it.each(['0.156.0', '0.157.1', '0.171.0', '0.177.4', '0.179.0'])('takes --no-daemon at %s', (version) => {
    expect(codexDaemonAutoStartOffArgs(NONE, undefined, version)).toEqual(['--no-daemon'])
    expect(codexDaemonAutoStartOffArgs([...NONE, '-c', 'tui.fullscreen_transcript=true'], '--search', version)).toEqual(['--no-daemon'])
  })

  it.each(['0.153.4', '0.155.1', null, undefined, '', 'unknown'])('takes nothing at %s, which does not know the flag or is not known', (version) => {
    expect(codexDaemonAutoStartOffArgs(NONE, undefined, version)).toEqual([])
  })

  it('an entry that runs Codex embedded takes the key, as before, at every version', () => {
    for (const version of ['0.155.1', '0.179.0', null]) expect(codexDaemonAutoStartOffArgs([...NONE, '-c', 'model_reasoning_effort=high'], undefined, version), String(version)).toEqual(['-c', KEY])
  })

  it('is not given twice where the user gives it', () => {
    expect(codexDaemonAutoStartOffArgs(NONE, '--search --no-daemon', '0.179.0')).toEqual([])
  })

  it('here: the version of the program the launch runs decides', () => {
    const launch = (version?: string) => buildCodexSpawn({ sessionId: SID, realmLaunch: linuxLaunch, codexOptions: { model: 'gpt-5.5', permissionsPreset: 'default' }, codexSandbox: { windows: false, ...(version ? { version } : {}) } }).args
    expect(launch('0.179.0')).toEqual([...NONE, '--no-daemon'])
    expect(launch('0.155.1')).toEqual(NONE)
    expect(launch()).toEqual(NONE)
  })
})

describe('the direct route', () => {
  it('an app -c: the key once, after every app -c and before the user\'s arguments', () => {
    const out = buildCodexSpawn({ sessionId: SID, realmLaunch: linuxLaunch, codexOptions: { ...EFFORT, extraArgs: '--add-dir=/srv/shared --search' } })
    const at = keyAt(out.args)
    expect(out.args.lastIndexOf('-c')).toBe(at)
    expect(out.args.slice(at + 2)).toEqual(['--add-dir=/srv/shared', '--search'])
    expect(out.logLine).toContain(`-c ${KEY}`)
  })

  it('the tool server on: the key once, after its entries', () => {
    ;(globalThis as { __dasPort?: number }).__dasPort = 19333
    const out = buildCodexSpawn({ sessionId: SID, realmLaunch: linuxLaunch, codexOptions: PLAIN })
    const at = keyAt(out.args)
    expect(out.args.indexOf('mcp_servers.conductor.enabled=true')).toBeLessThan(at)
    expect(out.args.lastIndexOf('-c')).toBe(at)
  })

  it('no app -c (Default, no effort, tools off), with no known version: no key, and Codex keeps whatever it does with its server', () => {
    const out = buildCodexSpawn({ sessionId: SID, realmLaunch: linuxLaunch, codexOptions: { ...PLAIN, permissionsPreset: 'default' } })
    expect(out.args).toEqual(['-m', 'gpt-5.5'])
  })

  it('the user\'s --strict-config: no key, and their arguments as given', () => {
    const out = buildCodexSpawn({ sessionId: SID, realmLaunch: linuxLaunch, codexOptions: { ...EFFORT, extraArgs: '--strict-config' } })
    expect(out.args).not.toContain(KEY)
    expect(out.args[out.args.length - 1]).toBe('--strict-config')
  })

  it('a Windows codex.exe started directly carries it the same way', () => {
    withWin32(() => {
      const out = buildCodexSpawn({ sessionId: SID, realmLaunch: { ...linuxLaunch, executable: EXE, env: winEnv }, codexOptions: EFFORT })
      expect(out.commandLine).toBeUndefined()
      keyAt(out.args)
    })
  })
})

describe('the npm launcher\'s cmd.exe line', () => {
  it('carries the key as plain words, before the user\'s arguments', () => {
    withWin32(() => {
      const out = buildCodexSpawn({ sessionId: SID, realmLaunch: { ...linuxLaunch, executable: SHIM, env: winEnv }, codexOptions: { ...EFFORT, extraArgs: '--search' } })
      expect(out.args).toEqual([])
      expect(out.commandLine).toContain(`-c model_reasoning_effort=high --sandbox workspace-write --ask-for-approval on-request -c approvals_reviewer=user -c ${KEY} --search"`)
      expect(out.commandLine!.split(` -c ${KEY}`)).toHaveLength(2)
    })
  })
})

describe('Ask Conductor', () => {
  it('its question on argv: the key among the flags, before `--`', () => {
    const help = process.platform === 'win32' ? 'C:\\res\\help' : '/res/help'
    const out = buildCodexSpawn({ sessionId: SID, cwd: help, realmLaunch: linuxLaunch, codexOptions: PLAIN, askPrompt: 'how do I add an account?', askProjectDocMaxBytes: 65536 })
    expect(out.askPromptOnArgv).toBe(true)
    const at = keyAt(out.args)
    expect(out.args.slice(at + 2)).toEqual(['--', 'how do I add an account?'])
    expect(out.logLine).toContain(`-c ${KEY}`)
  })
})

describe('an exact resume and the resume list', () => {
  it('an exact resume: `resume <id>`, then the flags with the key once', () => {
    const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-das-resume-')))
    try {
      const uuid = '019dd000-0001-7000-8000-0000000000b2'
      const at = new Date(Date.now() - 2 * 24 * 3600 * 1000)
      const day = path.join(home, 'sessions', String(at.getUTCFullYear()), String(at.getUTCMonth() + 1).padStart(2, '0'), String(at.getUTCDate()).padStart(2, '0'))
      fs.mkdirSync(day, { recursive: true })
      const cwd = fs.realpathSync.native(os.tmpdir())
      const meta = { timestamp: at.toISOString(), type: 'session_meta', payload: { id: uuid, cwd, cli_version: '0.157.1' } }
      fs.writeFileSync(path.join(day, `rollout-2026-11-21T10-00-00-${uuid}.jsonl`), JSON.stringify(meta) + '\n')
      const realm = { ...linuxLaunch, sessionsDir: path.join(home, 'sessions'), env: { ...linuxLaunch.env, CODEX_HOME: home } }
      const out = buildCodexSpawn({ sessionId: SID, realmLaunch: realm, cwd, codexOptions: EFFORT, resume: { uuid, cwd } })
      expect(out.resumeId).toBe(uuid)
      expect(out.args.slice(0, 2)).toEqual(['resume', uuid])
      expect(out.args.lastIndexOf('-c')).toBe(keyAt(out.args))
    } finally {
      fs.rmSync(home, { recursive: true, force: true })
    }
  })

  it('the resume list: the picker gets the flags with the key once, and hands them on as they are', () => {
    const res = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-das-picker-')))
    let pickDir: string | null = null
    try {
      fs.mkdirSync(path.join(res, 'scripts'), { mode: 0o700 })
      const script = path.join(res, 'scripts', 'codex-resume-picker.js')
      fs.writeFileSync(script, '// staged for the test\n', { mode: 0o600 })
      __markScriptFoldersCheckedForTests(res)
      ;(globalThis as { __dasResDir?: string }).__dasResDir = res
      const pickerLaunch = { ...linuxLaunch, env: { ...linuxLaunch.env, PATH: process.platform === 'win32' ? 'C:\\ccc-test-only\\nodejs' : '/usr/bin' } }
      const out = buildCodexSpawn({ sessionId: SID, realmLaunch: pickerLaunch, codexOptions: EFFORT, useResumePicker: true })
      pickDir = out.pickFile ? path.dirname(out.pickFile) : null
      expect(out.args[0]).toBe(script)
      expect(out.args.lastIndexOf('-c')).toBe(keyAt(out.args))
    } finally {
      delete (globalThis as { __dasResDir?: string }).__dasResDir
      if (pickDir) {
        try { fs.rmSync(path.join(pickDir, 'pick.json'), { force: true }); fs.rmdirSync(pickDir) } catch { /* left for the OS */ }
      }
      fs.rmSync(res, { recursive: true, force: true })
    }
  })
})

describe('a launch the session helper holds (its tool server as the helper\'s relay)', () => {
  const RELAY = { helperPath: 'C:\\aicc\\helper\\0.1.0-0123456789ab\\aicc-helper.exe', store: 'C:\\aicc\\helper\\store', sid: 'ag0123456789abcdef0123456789abcd' }
  const POSIX_RELAY = { helperPath: '/home/u/.ai-code-conductor/helper/0.1.0-0123456789ab/aicc-helper', store: '/home/u/.ai-code-conductor/helper/store', sid: 'ag0123456789abcdef0123456789abcd' }

  it('an argument list: the relay in place of the loopback entries, and the key kept once, last of the app\'s -c', () => {
    ;(globalThis as { __dasPort?: number }).__dasPort = 19333
    const b = buildCodexSpawn({ sessionId: SID, realmLaunch: linuxLaunch, codexOptions: PLAIN })
    const answer = codexHeldToolLaunch(SID, { file: b.cmd, args: b.args, env: b.env }, POSIX_RELAY, 'linux') as { args: string[] }
    expect(Array.isArray(answer.args)).toBe(true)
    expect(answer.args.some((a) => a.startsWith('mcp_servers.conductor.command='))).toBe(true)
    expect(answer.args.lastIndexOf('-c')).toBe(keyAt(answer.args))
  })

  it('a cmd.exe line (a batch launcher that is not npm\'s) is not rewritten: it goes as built, with the key once', () => {
    ;(globalThis as { __dasPort?: number }).__dasPort = 19333
    withWin32(() => {
      const b = buildCodexSpawn({ sessionId: SID, realmLaunch: { ...linuxLaunch, executable: SHIM, env: winEnv }, codexOptions: PLAIN })
      expect(codexHeldToolLaunch(SID, { file: b.cmd, args: b.commandLine!, env: b.env }, RELAY, 'win32')).toEqual({ refused: 'cmd-line' })
      expect(b.commandLine!.split(` -c ${KEY}`)).toHaveLength(2)
    })
  })
})

// CXSB (2.1.3-beta.35, Part 1): the app chooses Codex's Windows sandbox on
// every launch, so Codex's own sandbox menu, and the administrator setup its
// first option starts, never comes up by itself in an app tab. The rule
// (session-flags.ts codexWindowsSandboxChoice), then every route the builder
// has carrying the same entry right after the leading flags, with the daemon
// key still added when that entry is the launch's only app `-c`.
const { codexWindowsSandboxChoice, codexWindowsSandboxArgs } = await import('../../../../src/main/providers/codex/spawn')
const { codexCmdExeTarget } = await import('../../../../src/main/providers/codex/spawn')

describe('CXSB: the Windows sandbox choice (codexWindowsSandboxChoice)', () => {
  const MXC_OK = { available: true, denyRead: true }
  const MXC_NO = { available: false, denyRead: false }
  it.each([
    ['not Windows', { windows: false, version: '0.170.0', mxc: MXC_OK, elevated: 'complete' as const }, null],
    ['no facts at all', undefined, null],
    ['MXC: 0.162.0 with the check passed', { windows: true, version: '0.162.0', mxc: MXC_OK }, 'mxc'],
    ['MXC: a newer Codex with the check passed', { windows: true, version: '0.177.1', mxc: MXC_OK, elevated: 'complete' as const }, 'mxc'],
    ['MXC: below 0.162.0 even with a passed reading', { windows: true, version: '0.161.9', mxc: MXC_OK }, 'unelevated'],
    ['MXC: a prerelease of 0.162.0 is below it', { windows: true, version: '0.162.0-alpha.1', mxc: MXC_OK }, 'unelevated'],
    ['MXC: the version not known', { windows: true, version: null, mxc: MXC_OK }, 'unelevated'],
    ['MXC: the check did not pass', { windows: true, version: '0.170.0', mxc: MXC_NO }, 'unelevated'],
    ['MXC: not asked yet', { windows: true, version: '0.170.0', mxc: null }, 'unelevated'],
    ['administrator: complete, no saved choice', { windows: true, version: '0.155.1', elevated: 'complete' as const }, 'elevated'],
    ['administrator: complete, saved elevated', { windows: true, version: '0.153.4', elevated: 'complete' as const, savedChoice: 'elevated' }, 'elevated'],
    ['administrator: complete, MXC not passed', { windows: true, version: '0.170.0', mxc: MXC_NO, elevated: 'complete' as const }, 'elevated'],
    ['administrator: complete but saved unelevated', { windows: true, version: '0.155.1', elevated: 'complete' as const, savedChoice: 'unelevated' }, 'unelevated'],
    ['administrator: complete but failed on this account', { windows: true, version: '0.155.1', elevated: 'complete' as const, elevatedFailed: true }, 'unelevated'],
    ['administrator: not complete', { windows: true, version: '0.155.1', elevated: 'incomplete' as const }, 'unelevated'],
    ['administrator: marker unreadable', { windows: true, version: '0.155.1', elevated: 'unreadable' as const }, 'unelevated'],
    ['nothing known on Windows', { windows: true }, 'unelevated'],
  ])('%s', (_name, facts, want) => {
    expect(codexWindowsSandboxChoice(facts)).toBe(want)
  })

  // 2.1.3-beta.42 (#852): the choice is every launch's, Unrestricted's too, so
  // a session that goes back from full access in the tab has a real sandbox.
  it('is the same whatever the permissions choice: every one of them carries it', async () => {
    const { CODEX_PERMISSION_PRESETS } = await import('../../../../src/shared/types')
    for (const preset of CODEX_PERMISSION_PRESETS) {
      const out = withWin32(() => buildCodexSpawn({ sessionId: SID, realmLaunch: { ...linuxLaunch, executable: EXE, env: winEnv }, codexOptions: { ...PLAIN, permissionsPreset: preset }, codexSandbox: { windows: true, version: '0.155.1', elevated: 'complete' } }))
      expect(cValues(out.args), preset).toContain('windows.sandbox=elevated')
    }
  })

  it('the entry: one -c of plain words, nothing for none or a word it does not know', () => {
    expect(codexWindowsSandboxArgs('mxc')).toEqual(['-c', 'windows.sandbox=mxc'])
    expect(codexWindowsSandboxArgs('elevated')).toEqual(['-c', 'windows.sandbox=elevated'])
    expect(codexWindowsSandboxArgs('unelevated')).toEqual(['-c', 'windows.sandbox=unelevated'])
    expect(codexWindowsSandboxArgs(null)).toEqual([])
    expect(codexWindowsSandboxArgs('none' as never)).toEqual([])
  })
})

describe('CXSB: every route carries the chosen sandbox right after the leading flags', () => {
  const WIN = { windows: true, version: '0.155.1' }
  const ENTRY = 'windows.sandbox=unelevated'
  /** The entry's `-c`, after checking it is there exactly once and follows the approval policy. */
  function entryAt(args: readonly string[], value = ENTRY): number {
    expect(cValues(args).filter((v) => v === value)).toHaveLength(1)
    const at = args.indexOf(value) - 1
    expect(args[at]).toBe('-c')
    expect(args[at - 2]).toBe('--ask-for-approval')
    return at
  }

  it('the direct route (codex.exe): the entry, and the daemon key though it is the only app -c', () => {
    withWin32(() => {
      const out = buildCodexSpawn({ sessionId: SID, realmLaunch: { ...linuxLaunch, executable: EXE, env: winEnv }, codexOptions: PLAIN, codexSandbox: WIN })
      expect(out.args).toEqual(['-m', 'gpt-5.5', '--sandbox', 'workspace-write', '--ask-for-approval', 'on-request', '-c', ENTRY, '-c', 'approvals_reviewer=user', '-c', KEY])
      expect(entryAt(out.args)).toBeLessThan(keyAt(out.args))
      expect(out.logLine).toContain(`-c ${ENTRY}`)
    })
  })

  // Fix round (review NIT): the choice is made once, by the builder, and
  // handed back with the launch, so the launch's log and its run's sink
  // name the sandbox the argv carries.
  it('the builder hands back the sandbox it gave, and none where it gave none', () => {
    withWin32(() => {
      const facts = [
        [WIN, 'unelevated'],
        [{ ...WIN, elevated: 'complete' as const }, 'elevated'],
        [{ ...WIN, version: '0.170.0', mxc: { available: true, denyRead: false } }, 'mxc'],
      ] as const
      for (const [f, want] of facts) {
        const out = buildCodexSpawn({ sessionId: SID, realmLaunch: { ...linuxLaunch, executable: EXE, env: winEnv }, codexOptions: PLAIN, codexSandbox: f })
        expect(out.codexWindowsSandbox).toBe(want)
        entryAt(out.args, `windows.sandbox=${want}`)
      }
      const free = buildCodexSpawn({ sessionId: SID, realmLaunch: { ...linuxLaunch, executable: EXE, env: winEnv }, codexOptions: { ...PLAIN, permissionsPreset: 'unrestricted' }, codexSandbox: WIN })
      expect(free.codexWindowsSandbox).toBe('unelevated')
      expect(cValues(free.args)).toContain('windows.sandbox=unelevated')
    })
  })

  it('the npm launcher\'s cmd.exe line: the entry as plain words the line takes unchanged', () => {
    withWin32(() => {
      const out = buildCodexSpawn({ sessionId: SID, realmLaunch: { ...linuxLaunch, executable: SHIM, env: winEnv }, codexOptions: { ...EFFORT, extraArgs: '--search' }, codexSandbox: { ...WIN, version: '0.170.0', mxc: { available: true, denyRead: false } } })
      expect(out.commandLine).toContain('--ask-for-approval on-request -c windows.sandbox=mxc -c approvals_reviewer=user -c features.daemon_auto_start=false --search"')
      expect(() => codexCmdExeTarget(SHIM, ['-c', 'windows.sandbox=mxc', '-c', 'windows.sandbox=elevated', '-c', ENTRY], winEnv)).not.toThrow()
    })
  })

  it('the resume list: the picker hands the entry on with the flags', () => {
    const res = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-cxsb-picker-')))
    let pickDir: string | null = null
    try {
      fs.mkdirSync(path.join(res, 'scripts'), { mode: 0o700 })
      fs.writeFileSync(path.join(res, 'scripts', 'codex-resume-picker.js'), '// staged for the test\n', { mode: 0o600 })
      __markScriptFoldersCheckedForTests(res)
      ;(globalThis as { __dasResDir?: string }).__dasResDir = res
      const pickerLaunch = { ...linuxLaunch, env: { ...linuxLaunch.env, PATH: process.platform === 'win32' ? 'C:\\ccc-test-only\\nodejs' : '/usr/bin' } }
      const out = buildCodexSpawn({ sessionId: SID, realmLaunch: pickerLaunch, codexOptions: PLAIN, useResumePicker: true, codexSandbox: { ...WIN, elevated: 'complete' } })
      pickDir = out.pickFile ? path.dirname(out.pickFile) : null
      entryAt(out.args, 'windows.sandbox=elevated')
      keyAt(out.args)
    } finally {
      delete (globalThis as { __dasResDir?: string }).__dasResDir
      if (pickDir) {
        try { fs.rmSync(path.join(pickDir, 'pick.json'), { force: true }); fs.rmdirSync(pickDir) } catch { /* left for the OS */ }
      }
      fs.rmSync(res, { recursive: true, force: true })
    }
  })

  it('a held launch keeps the entry: the relay rewrite on an argument list, and a cmd.exe line as built', () => {
    ;(globalThis as { __dasPort?: number }).__dasPort = 19333
    const RELAY = { helperPath: 'C:\\aicc\\helper\\0.1.0-0123456789ab\\aicc-helper.exe', store: 'C:\\aicc\\helper\\store', sid: 'ag0123456789abcdef0123456789abcd' }
    withWin32(() => {
      const direct = buildCodexSpawn({ sessionId: SID, realmLaunch: { ...linuxLaunch, executable: EXE, env: winEnv }, codexOptions: PLAIN, codexSandbox: WIN })
      const a = codexHeldToolLaunch(SID, { file: direct.cmd, args: direct.args, env: direct.env }, RELAY, 'win32') as { args: string[] }
      entryAt(a.args)
      const line = buildCodexSpawn({ sessionId: SID, realmLaunch: { ...linuxLaunch, executable: SHIM, env: winEnv }, codexOptions: PLAIN, codexSandbox: WIN })
      expect(codexHeldToolLaunch(SID, { file: line.cmd, args: line.commandLine!, env: line.env }, RELAY, 'win32')).toEqual({ refused: 'cmd-line' })
      expect(line.commandLine!.split(` -c ${ENTRY}`)).toHaveLength(2)
    })
  })

  it('an exact resume: `resume <id>`, then the flags with the entry', () => {
    const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-cxsb-resume-')))
    try {
      const uuid = '019dd000-0001-7000-8000-0000000000c3'
      const at = new Date(Date.now() - 2 * 24 * 3600 * 1000)
      const day = path.join(home, 'sessions', String(at.getUTCFullYear()), String(at.getUTCMonth() + 1).padStart(2, '0'), String(at.getUTCDate()).padStart(2, '0'))
      fs.mkdirSync(day, { recursive: true })
      const cwd = fs.realpathSync.native(os.tmpdir())
      fs.writeFileSync(path.join(day, `rollout-2026-11-21T10-00-00-${uuid}.jsonl`), JSON.stringify({ timestamp: at.toISOString(), type: 'session_meta', payload: { id: uuid, cwd, cli_version: '0.155.1' } }) + '\n')
      const realm = { ...linuxLaunch, sessionsDir: path.join(home, 'sessions'), env: { ...linuxLaunch.env, CODEX_HOME: home } }
      const out = buildCodexSpawn({ sessionId: SID, realmLaunch: realm, cwd, codexOptions: PLAIN, resume: { uuid, cwd }, codexSandbox: WIN })
      expect(out.args.slice(0, 2)).toEqual(['resume', uuid])
      entryAt(out.args)
    } finally {
      fs.rmSync(home, { recursive: true, force: true })
    }
  })

  it('a launch off Windows: no entry', () => {
    const off = buildCodexSpawn({ sessionId: SID, realmLaunch: linuxLaunch, codexOptions: PLAIN, codexSandbox: { windows: false } })
    expect(off.args).toEqual(['-m', 'gpt-5.5', '--sandbox', 'workspace-write', '--ask-for-approval', 'on-request', '-c', 'approvals_reviewer=user', '-c', KEY])
  })
})

// ---------------------------------------------------------------------------
// The read (2.1.3-beta.38, the Codex -c lane): every config key the app puts
// on a Codex launch with -c, read against Codex's own source at four release
// tags (tests/fixtures/cli-config-routes.json: tag, commit, path, file
// sha256 and the verbatim lines, as the keyring pin in
// tests/wp1/codex-pinned-source-contract.test.ts records them). Codex 0.175.0
// deprecated -c and takes only a frozen legacy list of keys there (CXF38:
// read at rust-v0.175.0 and rust-v0.174.0, the record's legacyFrom; the lane
// before had it at 0.177.0). For each
// key and version the record says whether -c still takes it, whether a
// dedicated flag sets it and whether a per-launch config layer could carry
// it, then the rule's answer (a flag every supported version has, else a
// layer every supported version has, else -c on the closed list). A change
// of the minimum, pinned or newest tested version without a re-read fails
// here. Pure: it reads the record and two recorded help files.
// ---------------------------------------------------------------------------
const { CODEX_MIN_SUPPORTED_VERSION, CODEX_PINNED_CLI_VERSION, CODEX_MAX_TESTED_VERSION, codexVersionAtLeast } = await import('../../../../src/main/providers/codex/cli-contract')

interface RouteExcerpt { line: number; text: string; named?: true }
interface RouteSource { role: string; path: string; sha256: string; what: string; excerpt: RouteExcerpt[] }
interface RouteVersion {
  version: string; role: string; tag: string; tagObjectSha: string; commitSha: string; fetchedAt: string; published?: string
  sources: RouteSource[]; absent?: string[]
  help: { from: string; flags: { top: string[]; exec: string[] }; sha256?: { top: string; exec: string }; excerpt?: RouteExcerpt[]; sameAs?: { version: string; roles: string[] } }
}
interface RouteAnswer { legacy: 'listed' | 'no-list'; field?: string; flag: string | null; layer: string | null }
interface RouteKey { key: string; family: string; securityBearing: boolean; emittedBy: string[]; versions: Record<string, RouteAnswer>; route: string; reason: string; liftedBy: string }
interface RouteRecord {
  readAt: string; launchKinds: Record<string, string>
  layer: { flag: string; file: string; inVersions: string[]; usable: boolean; findings: Array<{ id: string; what: string; evidence: string[] }> }
  embedded: { byVersion: Record<string, string>; keptBy: string }
  versions: RouteVersion[]; keys: RouteKey[]
  legacyFrom: {
    what: string; fetchedAt: string
    first: { version: string; tag: string; tagObjectSha: string; commitSha: string; sources: RouteSource[] }
    lastWithout: { version: string; tag: string; tagObjectSha: string; commitSha: string; absent: string[]; sources: RouteSource[] }
  }
}
/** Where the record's sources are: the upstream repository and its Rust
 *  workspace, which each source path is relative to. The record names Codex
 *  nowhere (no new file of this lane carries the name: the WP1 legacy gate
 *  tracks every file that does), so its few quoted lines that name it are
 *  here, by version, source and line, and put back on load. */
const UPSTREAM = { repo: 'https://github.com/openai/codex', workspace: 'codex-rs' }
const NAMED_LINES: Record<string, string> = {
  "0.153.4 profile-flag 34": "    /// Layer $CODEX_HOME/<name>.config.toml on top of the base user config.",
  "0.153.4 layer-order 31": "4. `Project` config (`.codex/config.toml`)",
  "0.153.4 layer-order 35": "8. `System` config (`/etc/codex/config.toml` or the Windows system config path)",
  "0.153.4 user-config-ignored 117": "/// - profile   `${CODEX_HOME}/<name>.config.toml`, when selected",
  "0.155.1 profile-flag 34": "    /// Layer $CODEX_HOME/<name>.config.toml on top of the base user config.",
  "0.155.1 layer-order 31": "4. `Project` config (`.codex/config.toml`)",
  "0.155.1 layer-order 35": "8. `System` config (`/etc/codex/config.toml` or the Windows system config path)",
  "0.155.1 user-config-ignored 120": "/// - profile   `${CODEX_HOME}/<name>.config.toml`, when selected",
  "0.177.1 profile-flag 38": "    /// Layer $CODEX_HOME/<name>.config.toml on top of the base user config.",
  "0.177.1 layer-order 31": "4. `Project` config (`.codex/config.toml`)",
  "0.177.1 layer-order 35": "8. `System` config (`/etc/codex/config.toml` or the Windows system config path)",
  "0.177.1 user-config-ignored 171": "/// - profile   `${CODEX_HOME}/<name>.config.toml`, when selected",
  "0.177.1 legacy-fields 9": "            \"agents allow_login_shell allow_symlinked_codex_home analytics approval_policy approvals_reviewer",
  "0.177.1 help 89": "          Layer $CODEX_HOME/<name>.config.toml on top of the base user config",
  "0.177.4 profile-flag 38": "    /// Layer $CODEX_HOME/<name>.config.toml on top of the base user config.",
  "0.177.4 layer-order 31": "4. `Project` config (`.codex/config.toml`)",
  "0.177.4 layer-order 35": "8. `System` config (`/etc/codex/config.toml` or the Windows system config path)",
  "0.177.4 user-config-ignored 171": "/// - profile   `${CODEX_HOME}/<name>.config.toml`, when selected",
  "0.177.4 legacy-fields 9": "            \"agents allow_login_shell allow_symlinked_codex_home analytics approval_policy approvals_reviewer",
  "0.175.0 legacy-fields 9": "            \"agents allow_login_shell allow_symlinked_codex_home analytics approval_policy approvals_reviewer",
}
const ROUTES = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../fixtures/cli-config-routes.json'), 'utf8')) as RouteRecord
const namedUsed = new Set<string>()
const putBack = (at: string, e: RouteExcerpt): RouteExcerpt => {
  if (!e.named) return e
  const key = `${at} ${e.line}`
  if (!(key in NAMED_LINES)) throw new Error(`no quoted line for ${key}`)
  namedUsed.add(key)
  return { line: e.line, text: NAMED_LINES[key] }
}
for (const v of ROUTES.versions) {
  for (const src of v.sources) src.excerpt = src.excerpt.map((e) => putBack(`${v.version} ${src.role}`, e))
  if (v.help.excerpt) v.help.excerpt = v.help.excerpt.map((e) => putBack(`${v.version} help`, e))
}
for (const at of [ROUTES.legacyFrom.first, ROUTES.legacyFrom.lastWithout]) {
  for (const src of at.sources) src.excerpt = src.excerpt.map((e) => putBack(`${at.version} ${src.role}`, e))
}
/** Not the read's subject (named here, where the gate tracks the name). */
const NOT_SUBJECT = [
  { what: 'a -c the user types into a config\'s extra arguments', why: 'the user\'s own words; shared/extra-args.ts codexExtraArgsProblem refuses -c, --config, --enable, --disable and -p/--profile there before the launch, so none reaches a line' },
  { what: 'git\'s -c in scripts/lib/codex-resume-picker-lib.js (GIT_WORKTREE_ARGS)', why: 'an option of git, not of Codex' },
]
const READ_ROLES = ['override-flag', 'profile-flag', 'profile-name', 'layer-order', 'user-file-writes', 'hook-trust-key', 'user-config-ignored']
const LEGACY_ROLES = ['legacy-fields', 'embedded-exclusion', 'embedded-warning', 'hook-trust-write', 'settings-write-target', 'no-daemon-flag']
/** CXF38: the first release with the legacy list (the record's legacyFrom). */
const LEGACY_FROM = '0.175.0'
const routeText = (v: RouteVersion, role: string): string => {
  const s = v.sources.find((x) => x.role === role)
  expect(s, `${v.version}: no ${role} excerpt`).toBeDefined()
  return s!.excerpt.map((e) => e.text).join('\n')
}
/** The long options a recorded help capture lists. */
const helpLongFlags = (capture: string): string[] => {
  const stdout = capture.split('--- stdout')[1]?.split('--- stderr')[0] ?? ''
  const out = new Set<string>()
  for (const l of stdout.split(/\r?\n/)) { const m = /^\s{2,6}(?:-[A-Za-z], )?(--[a-z][a-z0-9-]*)/.exec(l); if (m) out.add(m[1]) }
  return [...out].sort()
}
/** The rule, in its order: a dedicated flag every supported version has, else
 *  a per-launch layer every supported version has (and that carries the key
 *  without changing what the launch does), else -c on the closed list. */
function ruleAnswer(k: RouteKey): string {
  const answers = ROUTES.versions.map((v) => k.versions[v.version])
  const flag = answers[0]?.flag
  if (flag && answers.every((a) => a.flag === flag)) return 'flag'
  if (ROUTES.layer.usable && answers.every((a) => a.layer === 'profile')) return 'layer'
  return '-c'
}

describe('the read: the route of each -c key the app sets, at four Codex versions', () => {
  it('covers exactly the minimum, the pinned, the newest tested and the newest published Codex, each at its release tag', () => {
    const byRole = Object.fromEntries(ROUTES.versions.map((v) => [v.role, v.version]))
    expect(Object.keys(byRole).sort()).toEqual(['max-tested', 'minimum', 'newest-published', 'pinned'])
    expect(ROUTES.versions).toHaveLength(4)
    // A version bump without a re-read fails here, as the keyring pin does.
    expect(byRole.minimum, 're-read the -c routes for the new minimum').toBe(CODEX_MIN_SUPPORTED_VERSION)
    expect(byRole.pinned, 're-read the -c routes for the new pin').toBe(CODEX_PINNED_CLI_VERSION)
    expect(byRole['max-tested'], 're-read the -c routes for the new newest tested').toBe(CODEX_MAX_TESTED_VERSION)
    expect(codexVersionAtLeast(byRole['newest-published'], CODEX_MAX_TESTED_VERSION)).toBe(true)
    const newest = ROUTES.versions.find((v) => v.role === 'newest-published')!
    expect(newest.published).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(Date.parse(newest.published!)).toBeLessThanOrEqual(Date.parse(ROUTES.readAt))
    for (const v of ROUTES.versions) {
      expect(v.tag, `${UPSTREAM.repo} tag for ${v.version}`).toBe(`rust-v${v.version}`)
      expect(v.commitSha, v.version).toMatch(/^[0-9a-f]{40}$/)
      expect(v.tagObjectSha, v.version).toMatch(/^[0-9a-f]{40}$/)
      expect(v.fetchedAt, v.version).toBe(ROUTES.readAt)
      const legacy = codexVersionAtLeast(v.version, LEGACY_FROM)
      expect(v.sources.map((s) => s.role).sort(), v.version).toEqual([...READ_ROLES, ...(legacy ? LEGACY_ROLES : [])].sort())
      if (!legacy) expect(v.absent, v.version).toEqual(['tui/src/daemon_startup.rs', 'utils/cli/src/legacy_fields.rs'])
      for (const s of v.sources) {
        expect(s.path, `${v.version} ${s.role}: relative to ${UPSTREAM.workspace}/`).toMatch(/^[a-z][\w/.-]*\.(rs|md)$/)
        expect(s.sha256, `${v.version} ${s.role}`).toMatch(/^[0-9a-f]{64}$/)
        expect(s.what.length, `${v.version} ${s.role}`).toBeGreaterThan(0)
        expect(s.excerpt.length, `${v.version} ${s.role}`).toBeGreaterThan(0)
        s.excerpt.forEach((e, i) => {
          expect(Number.isInteger(e.line) && e.line > 0, `${v.version} ${s.role} line ${e.line}`).toBe(true)
          if (i > 0) expect(e.line, `${v.version} ${s.role}: lines out of order`).toBeGreaterThan(s.excerpt[i - 1].line)
          expect(/^[\x20-\x7e]*$/.test(e.text), `${v.version} ${s.role} line ${e.line}`).toBe(true)
        })
      }
    }
    // Each quoted line held here is one the record leaves out, and each names Codex.
    expect([...namedUsed].sort()).toEqual(Object.keys(NAMED_LINES).sort())
    for (const [at, t] of Object.entries(NAMED_LINES)) expect(t, at).toMatch(/codex/i)
  })

  it('reads each version\'s own options: the two recorded help captures here, the newest tested from its CI capture, the newest published by its identical option sources', () => {
    for (const v of ROUTES.versions) {
      if (v.version === CODEX_MIN_SUPPORTED_VERSION || v.version === CODEX_PINNED_CLI_VERSION) {
        const dir = path.resolve(__dirname, `../../../fixtures/codex/cli/${v.version}/help`)
        expect(v.help.flags.top, v.version).toEqual(helpLongFlags(fs.readFileSync(path.join(dir, 'help.txt'), 'utf8')))
        expect(v.help.flags.exec, v.version).toEqual(helpLongFlags(fs.readFileSync(path.join(dir, 'exec-help.txt'), 'utf8')))
      } else if (v.help.sameAs) {
        const twin = ROUTES.versions.find((x) => x.version === v.help.sameAs!.version)!
        for (const role of v.help.sameAs.roles) expect(v.sources.find((s) => s.role === role)!.sha256, `${v.version} ${role}`).toBe(twin.sources.find((s) => s.role === role)!.sha256)
        expect(v.help.flags).toEqual(twin.help.flags)
      } else {
        expect(v.help.sha256!.top, v.version).toMatch(/^[0-9a-f]{64}$/)
        const text = v.help.excerpt!.map((e) => e.text).join('\n')
        expect(text, v.version).toMatch(/-c, --config <key=value>\n\s+Deprecated\. Override a legacy configuration key\./)
        expect(text, v.version).toMatch(/-p, --profile <CONFIG_PROFILE_V2>\n\s+Layer \$CODEX_HOME\/<name>\.config\.toml/)
      }
      expect(v.help.flags.top, v.version).toContain('--config')
      expect(v.help.flags.top, v.version).toContain('--profile')
      expect(v.help.flags.exec, v.version).toContain('--ignore-user-config')
      // The dedicated flag for embedded mode exists from 0.156.0 only.
      expect(v.help.flags.top.includes('--no-daemon'), v.version).toBe(codexVersionAtLeast(v.version, '0.156.0'))
    }
  })

  // CXF38 (2.1.3-beta.38), the -c audit: the list and the refusal begin at
  // rust-v0.175.0. Its -c option file is the 0.177.1 one byte for byte, and its
  // list has every key's words; rust-v0.174.0 has no list, and its -c takes any
  // key. The conformance run's control (tests/integration/codex-conformance-
  // lib.ts LEGACY_LIST_FROM_VERSION) and Sentinel's words go by the same line.
  it('the legacy list begins at 0.175.0: the first release reads the 0.177.1 check and every key\'s words, the release before has no list', () => {
    const { first, lastWithout } = ROUTES.legacyFrom
    expect(first.version).toBe(LEGACY_FROM)
    for (const at of [first, lastWithout]) {
      expect(at.tag).toBe(`rust-v${at.version}`)
      expect(at.commitSha, at.version).toMatch(/^[0-9a-f]{40}$/)
      expect(at.tagObjectSha, at.version).toMatch(/^[0-9a-f]{40}$/)
      for (const s of at.sources) {
        expect(s.sha256, `${at.version} ${s.role}`).toMatch(/^[0-9a-f]{64}$/)
        s.excerpt.forEach((e, i) => { if (i > 0) expect(e.line, `${at.version} ${s.role}`).toBeGreaterThan(s.excerpt[i - 1].line) })
      }
    }
    expect(codexVersionAtLeast(first.version, lastWithout.version)).toBe(true)
    expect(lastWithout.absent).toEqual(['utils/cli/src/legacy_fields.rs'])
    const recorded = ROUTES.versions.find((v) => v.version === '0.177.1')!
    const at = (where: { sources: RouteSource[] }, role: string) => where.sources.find((s) => s.role === role)!
    expect(at(first, 'override-flag').sha256).toBe(at(recorded, 'override-flag').sha256)
    expect(at(first, 'override-flag').excerpt).toEqual(at(recorded, 'override-flag').excerpt)
    const before = at(lastWithout, 'override-flag').excerpt.map((e) => e.text).join('\n')
    expect(before).toMatch(/short = 'c',\n\s+long = "config",/)
    expect(before).not.toMatch(/legacy/)
    const fields = at(first, 'legacy-fields').excerpt.map((e) => e.text).join('\n')
    for (const k of ROUTES.keys) {
      const segments = k.versions['0.177.1'].field!.replace(/\{([^}]*)\}/, '$1').split(/[.,]/).filter((s) => s !== '*')
      for (const seg of segments) expect(fields, `${k.key} 0.175.0: ${seg}`).toMatch(new RegExp(`(^|[\\s"])${seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([\\s"]|$)`))
    }
    // Every recorded version at or after it reads the list; every one before it none.
    for (const v of ROUTES.versions) expect(v.sources.some((s) => s.role === 'legacy-fields'), v.version).toBe(codexVersionAtLeast(v.version, LEGACY_FROM))
  })

  // CXF38 fix round 1: the record's own words say where the list begins as
  // the record does. Nine of them still said 0.177.0 after the line moved.
  it('every text of the record that says where the legacy list begins names 0.175.0', () => {
    const texts: string[] = []
    const walk = (v: unknown): void => {
      if (typeof v === 'string') texts.push(v)
      else if (Array.isArray(v)) v.forEach(walk)
      else if (v && typeof v === 'object') Object.values(v).forEach(walk)
    }
    walk(ROUTES)
    const said = texts.filter((t) => /legacy list|frozen list/.test(t) && /\bfrom \d+\.\d+\.\d+/.test(t))
    expect(said.length).toBeGreaterThanOrEqual(9)
    for (const t of said) {
      for (const m of t.matchAll(/\bfrom (\d+\.\d+\.\d+)/g)) expect(m[1], t).toBe(LEGACY_FROM)
    }
  })

  it('-c takes every key on every version: any key before 0.175.0, the legacy list from it', () => {
    for (const v of ROUTES.versions) {
      const legacy = codexVersionAtLeast(v.version, LEGACY_FROM)
      const override = routeText(v, 'override-flag')
      expect(override, v.version).toMatch(/short = 'c',\n\s+long = "config",/)
      if (legacy) {
        expect(override, v.version).toMatch(/Deprecated\. Override a legacy configuration key\./)
        expect(override, v.version).toMatch(/unknown configuration field .* Use a dedicated flag or set the key in config\.toml\./)
      } else {
        expect(override, v.version).not.toMatch(/legacy/)
      }
      const fields = legacy ? routeText(v, 'legacy-fields') : ''
      for (const k of ROUTES.keys) {
        const a = k.versions[v.version]
        expect(a, `${k.key} has no answer for ${v.version}`).toBeDefined()
        expect(a.legacy, `${k.key} ${v.version}`).toBe(legacy ? 'listed' : 'no-list')
        if (!legacy) continue
        // Each segment the key takes through the list is a word of it.
        const segments = a.field!.replace(/\{([^}]*)\}/, '$1').split(/[.,]/).filter((s) => s !== '*')
        for (const seg of segments) expect(fields, `${k.key} ${v.version}: ${seg}`).toMatch(new RegExp(`(^|[\\s"])${seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([\\s"]|$)`))
      }
    }
  })

  it('every answer is backed: a flag is one the version lists, the layer is the version\'s --profile', () => {
    for (const k of ROUTES.keys) {
      expect(Object.keys(k.versions).sort(), k.key).toEqual(ROUTES.versions.map((v) => v.version).sort())
      for (const v of ROUTES.versions) {
        const a = k.versions[v.version]
        if (a.flag !== null) expect([...v.help.flags.top, ...v.help.flags.exec], `${k.key} ${v.version}`).toContain(a.flag)
        expect(a.layer, `${k.key} ${v.version}`).toBe('profile')
        expect(routeText(v, 'profile-flag'), v.version).toMatch(/Layer \$CODEX_HOME\/<name>\.config\.toml on top of the base user config\.\n\s+#\[arg\(long = "profile", short = 'p'\)\]/)
      }
    }
    expect(ROUTES.layer.inVersions).toEqual(ROUTES.versions.map((v) => v.version))
  })

  it('the per-launch layer is not usable, each finding read at every tag it names', () => {
    expect(ROUTES.layer.usable).toBe(false)
    expect(ROUTES.layer.findings.map((f) => f.id)).toEqual(['F1', 'F2', 'F3', 'F4', 'F5'])
    const f1 = ROUTES.layer.findings[0]
    expect(f1.evidence, 'F1 reads the layer order for the layers other than the profile').toContain('layer-order')
    expect(f1.what).toMatch(/No other layer is per launch: .*reads no environment variable that names a config file\./)
    for (const v of ROUTES.versions) {
      const legacy = codexVersionAtLeast(v.version, LEGACY_FROM)
      // F1: a plain name, so the file is in CODEX_HOME, the account's folder.
      expect(routeText(v, 'profile-name'), v.version).toMatch(/is_ascii_alphanumeric\(\) \|\| matches!\(byte, b'_' \| b'-'\)/)
      // F1, the other layers: the managed files (1, 2), the cloud bundle (7)
      // and the system file (8) are not per launch either (the managed file
      // is a fixed system path on Unix, the CLI's home folder elsewhere).
      expect(routeText(v, 'layer-order'), v.version).toMatch(/1\. `LegacyManagedConfigTomlFromMdm`[^\n]*\n2\. `LegacyManagedConfigTomlFromFile`[^\n]*\n3\. `SessionFlags`/)
      expect(routeText(v, 'layer-order'), v.version).toMatch(/6\. `User` config[^\n]*\n7\. `EnterpriseManaged` cloud-managed config bundle layers\n8\. `System` config \(`\/etc\/codex\/config\.toml` or the Windows system config path\)/)
      // F2: -c (the session flags) above a trusted project's file, the profile below it.
      expect(routeText(v, 'layer-order'), v.version).toMatch(/3\. `SessionFlags`[^\n]*\n4\. `Project` config[^\n]*\n5\. `User` profile config/)
      // F3: Codex's own writes go to the top user layer.
      expect(routeText(v, 'user-file-writes'), v.version).toMatch(/get_active_user_layer[\s\S]*\.rev\(\)[\s\S]*ConfigLayerSource::User/)
      if (legacy) {
        expect(routeText(v, 'hook-trust-write'), v.version).toMatch(/key_path: "hooks\.state"[\s\S]*file_path: None,/)
        expect(routeText(v, 'settings-write-target'), v.version).toMatch(/None => allowed_path\.clone\(\),/)
      }
      // F4: a hook's trust is keyed by its layer's path; -c's is one fixed name.
      expect(routeText(v, 'hook-trust-key'), v.version).toMatch(/key_source: source_path\.display\(\)\.to_string\(\),[\s\S]*SessionFlags => synthetic_layer_path\("<session-flags>\/config\.toml"\)/)
      // F5: the headless runs read no user layer.
      expect(routeText(v, 'user-config-ignored'), v.version).toMatch(/let ignore_user_config = overrides\.ignore_user_config;/)
      for (const f of ROUTES.layer.findings) for (const role of f.evidence) {
        if (!legacy && LEGACY_ROLES.includes(role)) continue
        expect(v.sources.some((s) => s.role === role), `${f.id} ${v.version}: ${role}`).toBe(true)
      }
    }
  })

  it('embedded mode: none to keep before 0.156.0; on 0.177.x the app\'s -c keys run Codex embedded and the daemon key keeps the warning off', () => {
    for (const v of ROUTES.versions) {
      expect(ROUTES.embedded.byVersion[v.version], v.version).toBeTruthy()
      if (!codexVersionAtLeast(v.version, LEGACY_FROM)) continue
      const ex = routeText(v, 'embedded-exclusion')
      expect(ex, v.version).toMatch(/if cli\.no_daemon \{\n\s+Some\("--no-daemon"\)/)
      expect(ex, v.version).toMatch(/config_profile_v2\.is_some\(\) \{\n\s+Some\("--profile"\)/)
      expect(ex, v.version).toMatch(/Some\(CONFIG_OVERRIDE_EXCLUSION\)/)
      const warn = routeText(v, 'embedded-warning')
      expect(warn, v.version).toMatch(/config\.features\.enabled\(Feature::DaemonAutoStart\)/)
      expect(warn, v.version).toMatch(/\.filter\(\|_\| auto_start_daemon\)/)
    }
    expect(ROUTES.keys.find((k) => k.key === 'features.daemon_auto_start'), 'the daemon key has its row').toBeDefined()
    expect(CODEX_DAEMON_AUTO_START_OFF).toBe('features.daemon_auto_start=false')
  })

  it('the rule\'s answer per key: no supported Codex has a flag or a usable layer for any of them, so each stays on -c with its reason and what would lift it', () => {
    expect(new Set(ROUTES.keys.map((k) => k.key)).size).toBe(ROUTES.keys.length)
    for (const k of ROUTES.keys) {
      expect(k.route, k.key).toBe(ruleAnswer(k))
      expect(k.reason.length, k.key).toBeGreaterThan(40)
      expect(k.liftedBy.length, k.key).toBeGreaterThan(10)
      expect(k.emittedBy.length, k.key).toBeGreaterThan(0)
      for (const kind of k.emittedBy) expect(Object.keys(ROUTES.launchKinds), `${k.key}: ${kind}`).toContain(kind)
    }
    // The one key a newer floor would lift: --no-daemon from 0.156.0.
    const daemon = ROUTES.keys.find((k) => k.key === 'features.daemon_auto_start')!
    expect(daemon.versions[CODEX_MIN_SUPPORTED_VERSION].flag).toBeNull()
    expect(daemon.versions[CODEX_MAX_TESTED_VERSION].flag).toBe('--no-daemon')
    expect(daemon.liftedBy).toMatch(/^0\.156\.0/)
  })
})

// ---------------------------------------------------------------------------
// The scan (2.1.3-beta.38, the Codex -c lane): each launch kind's line, built
// by the real builders, carries a -c entry only for a key on the closed list
// the read leaves (its keys whose route is -c), never --config, and each key
// on exactly the launch kinds the read's matrix names: a new key, a key that
// comes back after a move, a key a launch kind gains or loses, or a row no
// launch gives any more each fail here. The list only shrinks: a key that
// moves leaves it in the same commit. Not its subject (the read's
// notSubject): the user's own words, which stay last and untouched; git's
// -c (scripts/lib/codex-resume-picker-lib.js). A second, small check fails a
// new quoted '-c' or '--config' anywhere else in the provider's source, and
// holds each file's count of them exactly as recorded.
// ---------------------------------------------------------------------------
const { codexRemoteArgs } = await import('../../../../src/main/providers/codex/remote-launch')
const { codexCommandLine, codexReviewArgs, codexReviewCommandLine, CODEX_ANALYSIS_QUIET_FROM } = await import('../../../../src/main/providers/codex/cli-runner')
const { codexRemoteReview } = await import('../../../../src/main/providers/codex/remote-review')
const { codexAgentArgs } = await import('../../../../src/main/providers/codex/agent-run')
const { codexDenyProfileArgs, codexLoopbackToolEntries, codexRelayEntries } = await import('../../../../src/main/providers/codex/session-flags')
const { codexExtraArgWords } = await import('../../../../src/shared/extra-args')

/** The user's own extra arguments on the scanned session lines: words the
 *  app passes on as typed, last (a -c or -p there is refused before any
 *  launch: shared/extra-args.ts codexExtraArgsProblem). */
const USER_ARGS = '--search --add-dir /srv/shared'
const USER_WORDS = codexExtraArgWords(USER_ARGS)
/** A made-up Windows account folder with a space, an accent and an apostrophe. */
const ODD_HOME = 'C:\\Users\\Zo\u00eb O\'Brien Lee'
const WIN_EXE = 'C:\\codex\\codex.exe'
const SHELL_ENV = { SystemRoot: 'C:\\Windows', ComSpec: 'C:\\Windows\\System32\\cmd.exe' }
const MXC_FACTS = { windows: true, version: CODEX_MAX_TESTED_VERSION, mxc: { available: true, denyRead: true } }

/** The closed list: the read's keys that stay on -c. */
const CLOSED = ROUTES.keys.filter((k) => k.route === '-c')
/** Whether a dotted key matches a closed-list pattern ('*' is one segment). */
const keyMatches = (pattern: string, key: string): boolean => {
  const p = pattern.split('.')
  const k = key.split('.')
  return p.length === k.length && p.every((s, i) => s === '*' || s === k[i])
}
/** The words a cmd.exe line codexCmdExeTarget built hands the shim. */
function cmdLineWords(line: string): string[] {
  const head = '/d /v:off /s /c ""'
  expect(line.startsWith(head) && line.endsWith('"'), line).toBe(true)
  const body = line.slice(head.length, -1)
  return body.slice(body.indexOf('"') + 2).split(' ')
}
/** The app's -c entries of one line: the user's words (when given) checked
 *  last and as typed, then left out; no --config and no glued -c anywhere. */
function appEntries(words: readonly string[], user: readonly string[] = []): string[] {
  if (user.length > 0) expect(words.slice(-user.length), 'the user\'s words, last and untouched').toEqual([...user])
  const app = words.slice(0, words.length - user.length)
  for (const w of app) {
    expect(w === '--config' || w.startsWith('--config='), `--config on an app line: ${w}`).toBe(false)
    expect(/^-c./.test(w), `a glued -c on an app line: ${w}`).toBe(false)
  }
  const out = app.flatMap((w, i) => (app[i - 1] === '-c' ? [w] : []))
  expect(app[app.length - 1] === '-c', 'a -c with no entry').toBe(false)
  for (const e of out) expect(e.indexOf('='), `a -c entry with no key: ${e}`).toBeGreaterThan(0)
  return out
}

/** Every launch kind's lines, by the real builders, with everything the app
 *  can put on them turned on. */
function launchKindEntries(): Record<string, string[]> {
  ;(globalThis as { __dasPort?: number }).__dasPort = 19333
  // A resources folder holding the app's hook forwarder and the resume list's
  // script, so a session line here carries the hook entries as a real launch
  // does (hooks are pushed before anything a held launch rewrites) and the
  // resume list exists; a made-up Codex home holding one conversation for an
  // exact resume. Everything is removed below.
  const res = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-das-scan-')))
  let pickDir: string | null = null
  try {
    fs.mkdirSync(path.join(res, 'scripts'), { mode: 0o700 })
    for (const name of ['ccc-codex-hook.js', 'ccc-codex-hook.cmd', 'codex-resume-picker.js']) fs.writeFileSync(path.join(res, 'scripts', name), '// staged for the test\n', { mode: 0o600 })
    __markScriptFoldersCheckedForTests(res)
    ;(globalThis as { __dasResDir?: string }).__dasResDir = res
    const codexHooks = { hookFile: path.join(res, 'hook.json') }
    const home = path.join(res, 'home')
    const uuid = '019dd000-0001-7000-8000-0000000000b5'
    const cwdHere = fs.realpathSync.native(os.tmpdir())
    const at = new Date(Date.now() - 2 * 24 * 3600 * 1000)
    const day = path.join(home, 'sessions', String(at.getUTCFullYear()), String(at.getUTCMonth() + 1).padStart(2, '0'), String(at.getUTCDate()).padStart(2, '0'))
    fs.mkdirSync(day, { recursive: true })
    fs.writeFileSync(path.join(day, `rollout-2026-11-21T10-00-00-${uuid}.jsonl`), JSON.stringify({ timestamp: at.toISOString(), type: 'session_meta', payload: { id: uuid, cwd: cwdHere, cli_version: '0.155.1' } }) + '\n')
    const hereLaunch = { ...linuxLaunch, sessionsDir: path.join(home, 'sessions'), env: { ...linuxLaunch.env, CODEX_HOME: home, PATH: process.platform === 'win32' ? 'C:\\ccc-test-only\\nodejs' : '/usr/bin' } }
    // A session here: the direct route (Ask's bounds, an effort, the tool
    // server, the hooks, the Unrestricted approvals, the user's words), an
    // exact resume and the resume list (both with the hooks and the tool
    // server), and the npm launcher's cmd.exe line on Windows (MXC chosen).
    const here: CodexOptions = { model: 'gpt-5.5', reasoningEffort: 'high', permissionsPreset: 'unrestricted', extraArgs: USER_ARGS }
    const direct = buildCodexSpawn({ sessionId: SID, realmLaunch: hereLaunch, cwd: process.platform === 'win32' ? 'C:\\res\\help' : '/res/help', askProjectDocMaxBytes: 65536, codexOptions: here, codexHooks })
    // The hooks are on the line: were they ever dropped here, the matrix below would quietly lose them.
    expect(direct.hooksInstalled, 'the scan\'s session line carries the app\'s hooks').toBe(true)
    const exactResume = buildCodexSpawn({ sessionId: SID, realmLaunch: hereLaunch, cwd: cwdHere, codexOptions: here, codexHooks, resume: { uuid, cwd: cwdHere } })
    expect(exactResume.args.slice(0, 2)).toEqual(['resume', uuid])
    const resumeList = buildCodexSpawn({ sessionId: SID, realmLaunch: hereLaunch, codexOptions: here, codexHooks, useResumePicker: true })
    pickDir = resumeList.pickFile ? path.dirname(resumeList.pickFile) : null
    expect(resumeList.args[0], 'the resume list: its script first').toBe(path.join(res, 'scripts', 'codex-resume-picker.js'))
    const viaCmd = withWin32(() => buildCodexSpawn({ sessionId: SID, realmLaunch: { ...linuxLaunch, executable: SHIM, env: winEnv }, codexSandbox: MXC_FACTS, codexOptions: { ...EFFORT, extraArgs: USER_ARGS } }))
    const winDirect = withWin32(() => buildCodexSpawn({ sessionId: SID, realmLaunch: { ...linuxLaunch, executable: WIN_EXE, env: winEnv }, codexSandbox: MXC_FACTS, codexOptions: { ...EFFORT, extraArgs: USER_ARGS } }))
    const session = [...appEntries(direct.args, USER_WORDS), ...appEntries(exactResume.args, USER_WORDS), ...appEntries(resumeList.args, USER_WORDS), ...appEntries(cmdLineWords(viaCmd.commandLine!), USER_WORDS), ...appEntries(winDirect.args, USER_WORDS)]
    // A held session's relay form: the same lines with the tool server as the
    // helper's relay and everything else where it was (the hooks included:
    // spawn.ts pushes them before the holder's rewrite, which replaces the
    // three loopback entries only), one from a made-up account folder with a
    // space, an accent and an apostrophe (a multi-line TOML literal carries it).
    const sid = 'ag0123456789abcdef0123456789abcd'
    const posixRelay = { helperPath: '/home/u/.ai-code-conductor/helper/0.1.0-0123456789ab/aicc-helper', store: '/home/u/.ai-code-conductor/helper/store', sid }
    const oddRelay = { helperPath: `${ODD_HOME}\\AppData\\Local\\aicc\\helper\\aicc-helper.exe`, store: `${ODD_HOME}\\AppData\\Local\\aicc\\store`, sid }
    const r1 = codexHeldToolLaunch(SID, { file: direct.cmd, args: direct.args, env: direct.env }, posixRelay, 'linux') as { args: string[] }
    const r3 = codexHeldToolLaunch(SID, { file: winDirect.cmd, args: winDirect.args, env: winDirect.env }, oddRelay, 'win32') as { args: string[] }
    expect(r3.args).toContain(`mcp_servers.conductor.command='''${oddRelay.helperPath}'''`)
    // The resume list, held: node runs its script, which hands the flags on.
    const r4 = codexHeldToolLaunch(SID, { file: resumeList.cmd, args: resumeList.args, env: resumeList.env }, posixRelay, 'linux') as { args: string[] }
    expect(r1.args.some((a) => a.startsWith('hooks.')), 'a held session\'s relay line keeps the hooks').toBe(true)
    const relay = [...appEntries(r1.args, USER_WORDS), ...appEntries(r3.args, USER_WORDS), ...appEntries(r4.args, USER_WORDS)]
    // A session on another machine: a Linux one, and a Windows one whose
    // account folder has a space, an accent and an apostrophe.
    const remoteOpts = (co: CodexOptions) => ({ codexOptions: co, reconnect: false, cwd: '/home/dev/proj', settings: null, tools: true })
    const linuxHelper = { helperPath: '/home/dev/.aicc/0123456789abcdef0123456789abcdef/helper/0.1.0-0123456789ab/aicc-helper', store: '/home/dev/.aicc/0123456789abcdef0123456789abcdef/store', sid, folder: `/home/dev/.aicc/0123456789abcdef0123456789abcdef/sessions/${sid}` }
    const winHelper = { helperPath: `${ODD_HOME}\\.aicc\\0123456789abcdef0123456789abcdef\\helper\\0.1.0-0123456789ab\\aicc-helper.exe`, store: `${ODD_HOME}\\.aicc\\0123456789abcdef0123456789abcdef\\store`, sid, folder: `${ODD_HOME}\\.aicc\\0123456789abcdef0123456789abcdef\\sessions\\${sid}` }
    const remote = [
      ...appEntries(codexRemoteArgs(remoteOpts({ model: 'gpt-5.5', reasoningEffort: 'high', permissionsPreset: 'unrestricted', extraArgs: USER_ARGS }), linuxHelper, { codex: { path: '/home/dev/.local/bin/codex', version: CODEX_MAX_TESTED_VERSION } }), USER_WORDS),
      ...appEntries(codexRemoteArgs(remoteOpts({ ...EFFORT, extraArgs: USER_ARGS }), winHelper, { flavour: 'windows', codex: { path: `${ODD_HOME}\\AppData\\Roaming\\npm\\codex.cmd`, version: CODEX_MAX_TESTED_VERSION } }), USER_WORDS),
    ]
    // A review here and on another machine; the analysis and Insights runs;
    // an agent run; the two MXC checks; and the deny profile no launch gives.
    const asList = (c: { args: string[] } | { refused: string }): string[] => {
      expect('args' in c, JSON.stringify(c)).toBe(true)
      return (c as { args: string[] }).args
    }
    const review = [
      ...appEntries(codexReviewArgs({ model: 'gpt-5.5', effort: 'high' }) as string[]),
      ...appEntries(asList(codexReviewCommandLine(WIN_EXE, {}, 'win32', SHELL_ENV))),
      ...appEntries(codexRemoteReview.args({ effort: 'low' }, { flavour: 'windows' }) as string[]),
    ]
    const analysis = [
      ...appEntries(asList(codexCommandLine(WIN_EXE, 'analysis', 'win32', SHELL_ENV))),
      // And as the newest tested release is given it (its flags take some keys'
      // place), and as a release the quiet request reaches is given it: the keys
      // a text-only analysis also gets from there are on -c, so they need rows.
      ...appEntries(asList(codexCommandLine(WIN_EXE, 'analysis', 'win32', SHELL_ENV, CODEX_MAX_TESTED_VERSION))),
      ...appEntries(asList(codexCommandLine(WIN_EXE, 'analysis', 'win32', SHELL_ENV, CODEX_ANALYSIS_QUIET_FROM))),
      ...appEntries(asList(codexCommandLine('/opt/codex/bin/codex', 'insights', 'linux', {}))),
    ]
    const agent = appEntries(codexAgentArgs({ model: 'gpt-5.5', effort: 'high', sandbox: 'workspace-write', windowsSandbox: 'mxc' }) as string[])
    const probe = [
      ...appEntries(asList(codexCommandLine(WIN_EXE, 'sandbox-mxc', 'win32', SHELL_ENV))),
      ...appEntries(asList(codexCommandLine(WIN_EXE, 'sandbox-mxc-deny', 'win32', SHELL_ENV))),
    ]
    // The CLI's other runs carry no -c at all.
    for (const op of ['version', 'status', 'logout', 'login-browser', 'login-device', 'login-api-key', 'app-server', 'models', 'account-models'] as const) {
      expect(appEntries(asList(codexCommandLine(WIN_EXE, op, 'win32', SHELL_ENV))), op).toEqual([])
    }
    const denyProfile = appEntries(codexDenyProfileArgs({ name: 'aicc_0123abcd', extends: ':workspace', entries: [{ path: '~/.claude', access: 'deny' }, { path: '~/.claude/projects', access: 'read' }] }))
    // The line a holder runs for a session here is the builder's own.
    return { session, helper: [...session], remote, relay, review, analysis, agent, probe, 'deny-profile': denyProfile }
  } finally {
    delete (globalThis as { __dasPort?: number }).__dasPort
    delete (globalThis as { __dasResDir?: string }).__dasResDir
    if (pickDir) {
      try { fs.rmSync(path.join(pickDir, 'pick.json'), { force: true }); fs.rmdirSync(pickDir) } catch { /* left for the OS */ }
    }
    fs.rmSync(res, { recursive: true, force: true })
  }
}

describe('the scan: every launch kind\'s -c entries against the closed list the read leaves', () => {
  let kinds: Record<string, string[]> = {}
  beforeAll(() => { kinds = launchKindEntries() })

  it('scans every launch kind the read names, and only those', () => {
    expect(Object.keys(kinds).sort()).toEqual(Object.keys(ROUTES.launchKinds).sort())
  })

  it('every -c entry the app puts on any line is a key on the closed list', () => {
    for (const [kind, entries] of Object.entries(kinds)) {
      expect(entries.length, `${kind}: no -c entry scanned`).toBeGreaterThan(0)
      for (const e of entries) {
        const key = e.slice(0, e.indexOf('='))
        expect(CLOSED.some((k) => keyMatches(k.key, key)), `${kind}: -c ${key} is not on the closed list`).toBe(true)
      }
    }
  })

  it('each closed-list key is on exactly the launch kinds the read\'s matrix names (no stale row, no key gained or lost)', () => {
    for (const k of CLOSED) {
      const on = Object.entries(kinds).filter(([, entries]) => entries.some((e) => keyMatches(k.key, e.slice(0, e.indexOf('='))))).map(([kind]) => kind)
      expect(on.sort(), k.key).toEqual([...k.emittedBy].sort())
    }
  })

  it('a session line keeps Codex embedded and quiet: the daemon key, once, last of the app\'s entries, wherever the app has a key of its own', () => {
    for (const kind of ['remote', 'relay'] as const) {
      expect(kinds[kind].filter((e) => e === CODEX_DAEMON_AUTO_START_OFF).length, kind).toBeGreaterThan(0)
    }
    const line = buildCodexSpawn({ sessionId: SID, realmLaunch: linuxLaunch, codexOptions: { ...EFFORT, extraArgs: USER_ARGS } }).args
    const entries = appEntries(line, USER_WORDS)
    expect(entries[entries.length - 1]).toBe(CODEX_DAEMON_AUTO_START_OFF)
    expect(entries.filter((e) => e === CODEX_DAEMON_AUTO_START_OFF)).toHaveLength(1)
  })

  it('the deny profile carries every entry it is given, as one inline table of literal strings, and refuses a path no literal string holds', () => {
    const spaced = 'C:/Users/Zo\u00eb Lee/.ssh'
    expect(codexDenyProfileArgs({ name: 'aicc_0123abcd', extends: ':read-only', entries: [{ path: '~/.claude', access: 'deny' }, { path: spaced, access: 'deny' }, { path: '~/.claude/projects', access: 'read' }] })).toEqual([
      '-c', "default_permissions='aicc_0123abcd'",
      '-c', "permissions.aicc_0123abcd.extends=':read-only'",
      '-c', `permissions.aicc_0123abcd.filesystem={'~/.claude'='deny','${spaced}'='deny','~/.claude/projects'='read'}`,
    ])
    // An apostrophe in the folder: refused with its reason, never cut or quoted another way.
    expect(() => codexDenyProfileArgs({ name: 'aicc_0123abcd', extends: ':workspace', entries: [{ path: `${ODD_HOME}\\.ssh`, access: 'deny' }] })).toThrow('a permission profile entry cannot be given safely')
    expect(() => codexDenyProfileArgs({ name: 'aicc_0123abcd', extends: ':workspace', entries: [] })).toThrow('a permission profile entry cannot be given safely')
    expect(() => codexDenyProfileArgs({ name: 'project', extends: ':workspace', entries: [{ path: '~/.claude', access: 'deny' }] })).toThrow('not a permission profile name this app makes')
  })

  it('a held launch finds the loopback entries by the builder\'s own words: held-tool-launch.ts spells none of them, and the builder\'s entries are found for any port and id', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../../../src/main/providers/codex/held-tool-launch.ts'), 'utf8')
    expect(src, 'a loopback entry spelled in the matcher').not.toMatch(/mcp_servers\.conductor\.(url|enabled|bearer_token_env_var)|cccSessionId|CONDUCTOR_MCP_TOKEN/)
    const relay = { helperPath: '/home/u/.ai-code-conductor/helper/0.1.0-0123456789ab/aicc-helper', store: '/home/u/.ai-code-conductor/helper/store', sid: 'ag0123456789abcdef0123456789abcd' }
    for (const [port, id] of [[19333, SID], [1, 'a b/c?d=e&f'], [65535, 'café']] as const) {
      const entries = codexLoopbackToolEntries(port, id)
      expect(entries.filter((e) => e === '-c'), String(port)).toHaveLength(3)
      const held = codexHeldToolLaunch(id, { file: '/mock/path/codex', args: ['-m', 'gpt-5.5', ...entries, '--sandbox', 'read-only'], env: {} }, relay, 'linux') as { args: string[] }
      expect(held.args, String(port)).toEqual(['-m', 'gpt-5.5', ...codexRelayEntries(relay), '--sandbox', 'read-only'])
    }
  })

  it('names what is not its subject: the user\'s words and git\'s -c', () => {
    expect(NOT_SUBJECT.map((n) => n.what)).toEqual([
      'a -c the user types into a config\'s extra arguments',
      'git\'s -c in scripts/lib/codex-resume-picker-lib.js (GIT_WORKTREE_ARGS)',
    ])
    expect(fs.readFileSync(path.resolve(__dirname, '../../../../scripts/lib/codex-resume-picker-lib.js'), 'utf8')).toMatch(/GIT_WORKTREE_ARGS = Object\.freeze\(\['--no-pager', '-c', 'core\.fsmonitor=false'/)
  })

  it('no new quoted \'-c\' or \'--config\' in the provider\'s source outside the files the list names, and each file\'s count is as recorded', () => {
    // The files that build or read the app's -c entries. Each count is exact:
    // a drop shrinks this list in the same commit, so a count cannot fall and
    // later grow back unseen.
    const ALLOWED: Record<string, number> = {
      // cli-runner.ts: one of them reads its own constants' -c to give Codex's flag instead (codexExecFlags);
      // one gives a text-only analysis its quiet keys, from a release above the read's newest (2.1.3-beta.45).
      'agent-run.ts': 1, 'cli-runner.ts': 19, 'held-tool-launch.ts': 3, 'hooks.ts': 1,
      'session-flags.ts': 16, 'spawn.ts': 2,
    }
    const dir = path.resolve(__dirname, '../../../../src/main/providers/codex')
    const found: Record<string, number> = {}
    for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.ts'))) {
      const n = (fs.readFileSync(path.join(dir, name), 'utf8').match(/'-c'|"-c"|'--config'|"--config"/g) ?? []).length
      if (n > 0) found[name] = n
    }
    for (const [name, n] of Object.entries(found)) {
      expect(name in ALLOWED, `${name}: a quoted -c or --config outside the files the list names`).toBe(true)
      expect(n, `${name}: a different number of quoted -c or --config than the list records (a drop shrinks the list in the same commit)`).toBe(ALLOWED[name])
    }
    for (const name of Object.keys(ALLOWED)) expect(found[name] ?? 0, `${name}: listed but has none (shrink the list)`).toBeGreaterThan(0)
  })
})

// ---------------------------------------------------------------------------
// 2.1.3-beta.42 (#852): the words each permissions choice puts on the line.
// 'default' gives Codex no permission flag, so its own settings decide for a
// new conversation. From 0.160.0 a conversation already there keeps how it
// asks, and full access if it was given that (its sandbox is config.toml's
// again); before it, config.toml decides all three. Every named choice gives its
// sandbox, its approval policy and who answers its
// questions (approvals_reviewer), on every route a launch takes: the direct
// one, the npm launcher's cmd.exe line, a held launch, an exact resume, the
// resume list, and a session on another machine of either kind.
// ---------------------------------------------------------------------------
describe('the words of each permissions choice, on every route', () => {
  type Row = [import('../../../../src/shared/types').CodexPermissionsPreset, string[], 'user' | 'auto_review' | null]
  const ROWS: Row[] = [
    ['default', [], null],
    ['read-only', ['--sandbox', 'read-only', '--ask-for-approval', 'on-request'], 'user'],
    ['standard', ['--sandbox', 'workspace-write', '--ask-for-approval', 'on-request'], 'user'],
    ['plan', ['--sandbox', 'read-only', '--ask-for-approval', 'on-request'], 'user'],
    ['approve-for-me', ['--sandbox', 'workspace-write', '--ask-for-approval', 'on-request'], 'auto_review'],
    ['auto', ['--sandbox', 'workspace-write', '--ask-for-approval', 'never'], 'user'],
    ['unrestricted', ['--sandbox', 'danger-full-access', '--ask-for-approval', 'never'], 'user'],
  ]
  /** Everything of a line before the tool server, the hooks and the user's
   *  words: the model, the permissions, the Windows sandbox, who answers. */
  const head = (flags: string[], who: Row[2], sandbox: string | null): string[] =>
    ['-m', 'gpt-5.5', ...flags, ...(sandbox ? ['-c', `windows.sandbox=${sandbox}`] : []), ...(who ? ['-c', `approvals_reviewer=${who}`] : [])]
  /** The daemon key follows wherever the app has a -c of its own. */
  const whole = (flags: string[], who: Row[2], sandbox: string | null): string[] => {
    const h = head(flags, who, sandbox)
    return h.includes('-c') ? [...h, '-c', KEY] : h
  }
  const names = ROWS.map((r) => r[0])
  const rowOf = (p: (typeof names)[number]): Row => ROWS.find((r) => r[0] === p)!
  const co = (permissionsPreset: (typeof names)[number]): CodexOptions => ({ model: 'gpt-5.5', permissionsPreset })
  const WIN = { windows: true, version: '0.155.1' }
  const RELAY = { helperPath: '/home/u/.ai-code-conductor/helper/0.1.0-0123456789ab/aicc-helper', store: '/home/u/.ai-code-conductor/helper/store', sid: 'ag0123456789abcdef0123456789abcd' }

  it('names every choice of the one list', async () => {
    const { CODEX_PERMISSION_PRESETS } = await import('../../../../src/shared/types')
    expect([...names].sort()).toEqual([...CODEX_PERMISSION_PRESETS].sort())
  })

  it.each(names)('%s: the direct route', (preset) => {
    const [, flags, who] = rowOf(preset)
    const out = buildCodexSpawn({ sessionId: SID, realmLaunch: linuxLaunch, codexOptions: co(preset) })
    expect(out.args).toEqual(whole(flags, who, null))
  })

  it.each(names)('%s: the npm launcher\'s cmd.exe line on Windows', (preset) => {
    const [, flags, who] = rowOf(preset)
    withWin32(() => {
      const out = buildCodexSpawn({ sessionId: SID, realmLaunch: { ...linuxLaunch, executable: SHIM, env: winEnv }, codexOptions: co(preset), codexSandbox: WIN })
      expect(cmdLineWords(out.commandLine!)).toEqual(whole(flags, who, 'unelevated'))
    })
  })

  it.each(names)('%s: a launch the session helper holds', (preset) => {
    ;(globalThis as { __dasPort?: number }).__dasPort = 19333
    const [, flags, who] = rowOf(preset)
    const b = buildCodexSpawn({ sessionId: SID, realmLaunch: linuxLaunch, codexOptions: co(preset) })
    const held = codexHeldToolLaunch(SID, { file: b.cmd, args: b.args, env: b.env }, RELAY, 'linux') as { args: string[] }
    const before = head(flags, who, null)
    expect(held.args.slice(0, before.length)).toEqual(before)
    expect(held.args[before.length + 1]).toMatch(/^mcp_servers\.conductor\.command=/)
  })

  it.each(names)('%s: an exact resume and the resume list', (preset) => {
    const [, flags, who] = rowOf(preset)
    const res = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-das-words-')))
    let pickDir: string | null = null
    try {
      fs.mkdirSync(path.join(res, 'scripts'), { mode: 0o700 })
      const script = path.join(res, 'scripts', 'codex-resume-picker.js')
      fs.writeFileSync(script, '// staged for the test\n', { mode: 0o600 })
      __markScriptFoldersCheckedForTests(res)
      ;(globalThis as { __dasResDir?: string }).__dasResDir = res
      const home = path.join(res, 'home')
      const uuid = '019dd000-0001-7000-8000-0000000000b7'
      const cwd = fs.realpathSync.native(os.tmpdir())
      const at = new Date(Date.now() - 2 * 24 * 3600 * 1000)
      const day = path.join(home, 'sessions', String(at.getUTCFullYear()), String(at.getUTCMonth() + 1).padStart(2, '0'), String(at.getUTCDate()).padStart(2, '0'))
      fs.mkdirSync(day, { recursive: true })
      fs.writeFileSync(path.join(day, `rollout-2026-11-21T10-00-00-${uuid}.jsonl`), JSON.stringify({ timestamp: at.toISOString(), type: 'session_meta', payload: { id: uuid, cwd, cli_version: '0.157.1' } }) + '\n')
      const realm = { ...linuxLaunch, sessionsDir: path.join(home, 'sessions'), env: { ...linuxLaunch.env, CODEX_HOME: home, PATH: process.platform === 'win32' ? 'C:\\ccc-test-only\\nodejs' : '/usr/bin' } }
      const exact = buildCodexSpawn({ sessionId: SID, realmLaunch: realm, cwd, codexOptions: co(preset), resume: { uuid, cwd } })
      expect(exact.args).toEqual(['resume', uuid, ...whole(flags, who, null)])
      const list = buildCodexSpawn({ sessionId: SID, realmLaunch: realm, codexOptions: co(preset), useResumePicker: true })
      pickDir = list.pickFile ? path.dirname(list.pickFile) : null
      expect(list.args).toEqual([script, ...whole(flags, who, null)])
    } finally {
      delete (globalThis as { __dasResDir?: string }).__dasResDir
      if (pickDir) {
        try { fs.rmSync(path.join(pickDir, 'pick.json'), { force: true }); fs.rmdirSync(pickDir) } catch { /* left for the OS */ }
      }
      fs.rmSync(res, { recursive: true, force: true })
    }
  })

  it.each(names)('%s: a session on another machine, Linux or macOS, and Windows', (preset) => {
    const [, flags, who] = rowOf(preset)
    const opts = { codexOptions: co(preset), reconnect: false, cwd: '/home/dev/proj', settings: null, tools: true }
    const helper = { ...RELAY, folder: '/home/dev/.aicc/0123456789abcdef0123456789abcdef/sessions/ag0123456789abcdef0123456789abcd' }
    const posix = codexRemoteArgs(opts, helper, { flavour: 'posix', codex: { path: '/home/dev/.local/bin/codex', version: '0.155.1' } } as never)
    const linux = head(flags, who, null)
    expect(posix.slice(0, linux.length)).toEqual(linux)
    expect(posix[linux.length + 1]).toMatch(/^mcp_servers\.conductor\.command=/)
    const windows = codexRemoteArgs(opts, helper, { flavour: 'windows', codex: { path: 'C:\\codex\\codex.exe', version: '0.155.1' } })
    const win = head(flags, who, 'unelevated')
    expect(windows.slice(0, win.length)).toEqual(win)
    expect(windows[win.length + 1]).toMatch(/^mcp_servers\.conductor\.command=/)
  })

  it("'default' gives no permission flag at all, whatever else the line carries", () => {
    ;(globalThis as { __dasPort?: number }).__dasPort = 19333
    const out = buildCodexSpawn({ sessionId: SID, realmLaunch: linuxLaunch, codexOptions: { ...co('default'), reasoningEffort: 'high', extraArgs: '--search' } })
    expect(out.args.join(' ')).not.toMatch(/--sandbox|--ask-for-approval|approvals_reviewer/)
    expect(out.args).toContain('model_reasoning_effort=high')
  })
})

// 2.1.3-beta.42 (#852): LEAVING UNRESTRICTED. A resumed conversation keeps how it asks, and full access if it was given
// that, so a tab that goes from Unrestricted to Default would keep it. The window then asks for Standard on a conversation the start resumes
// (codexOptions.resumePermissions); a conversation the start begins follows Codex's own settings as any Default one does.
describe('a start on Default that leaves Unrestricted (resumePermissions)', () => {
  const RIGHTS = ['--sandbox', 'workspace-write', '--ask-for-approval', 'on-request', '-c', 'approvals_reviewer=user']
  const LEAVING: CodexOptions = { model: 'gpt-5.5', permissionsPreset: 'default', resumePermissions: 'standard' }
  const HEAD = ['-m', 'gpt-5.5']
  const RELAY = { helperPath: '/home/u/.ai-code-conductor/helper/0.1.0-0123456789ab/aicc-helper', store: '/home/u/.ai-code-conductor/helper/store', sid: 'ag0123456789abcdef0123456789abcd' }
  const UUID = '019dd000-0001-7000-8000-0000000000c1'

  /** A realm that holds the conversation, and a staged picker. */
  function withConversation(run: (at: { realm: typeof linuxLaunch; cwd: string; script: string; note: (pickFile?: string) => void }) => void): void {
    const res = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-das-leave-')))
    const picks: string[] = []
    try {
      fs.mkdirSync(path.join(res, 'scripts'), { mode: 0o700 })
      const script = path.join(res, 'scripts', 'codex-resume-picker.js')
      fs.writeFileSync(script, '// staged for the test\n', { mode: 0o600 })
      __markScriptFoldersCheckedForTests(res)
      ;(globalThis as { __dasResDir?: string }).__dasResDir = res
      const home = path.join(res, 'home')
      const cwd = fs.realpathSync.native(os.tmpdir())
      const at = new Date(Date.now() - 2 * 24 * 3600 * 1000)
      const day = path.join(home, 'sessions', String(at.getUTCFullYear()), String(at.getUTCMonth() + 1).padStart(2, '0'), String(at.getUTCDate()).padStart(2, '0'))
      fs.mkdirSync(day, { recursive: true })
      fs.writeFileSync(path.join(day, `rollout-2026-11-21T10-00-00-${UUID}.jsonl`), JSON.stringify({ timestamp: at.toISOString(), type: 'session_meta', payload: { id: UUID, cwd, cli_version: '0.157.1' } }) + '\n')
      const realm = { ...linuxLaunch, sessionsDir: path.join(home, 'sessions'), env: { ...linuxLaunch.env, CODEX_HOME: home, PATH: process.platform === 'win32' ? 'C:\\ccc-test-only\\nodejs' : '/usr/bin' } }
      run({ realm, cwd, script, note: (f) => { if (f) picks.push(path.dirname(f)) } })
    } finally {
      delete (globalThis as { __dasResDir?: string }).__dasResDir
      for (const dir of picks) { try { fs.rmSync(path.join(dir, 'pick.json'), { force: true }); fs.rmdirSync(dir) } catch { /* left for the OS */ } }
      fs.rmSync(res, { recursive: true, force: true })
    }
  }

  it('an exact resume gets Standard, right after the conversation it names', () => {
    withConversation(({ realm, cwd }) => {
      const out = buildCodexSpawn({ sessionId: SID, realmLaunch: realm, cwd, codexOptions: LEAVING, resume: { uuid: UUID, cwd } })
      expect(out.args).toEqual(['resume', UUID, ...RIGHTS, ...HEAD, '-c', KEY])
    })
  })

  it('the resume list is given the words for a pick, and a new conversation from it gets none', () => {
    withConversation(({ realm, script, note }) => {
      const out = buildCodexSpawn({ sessionId: SID, realmLaunch: realm, codexOptions: LEAVING, useResumePicker: true })
      note(out.pickFile)
      // The words are not on the line until a pick takes them, so they do not
      // decide the server: a new conversation from the list gets the line as is.
      expect(out.args).toEqual([script, ...HEAD])
      const newer = buildCodexSpawn({ sessionId: SID, realmLaunch: realm, codexOptions: LEAVING, useResumePicker: true, codexSandbox: { windows: false, version: '0.179.0' } })
      note(newer.pickFile)
      expect(newer.args).toEqual([script, ...HEAD, '--no-daemon'])
      expect(JSON.parse(out.env.CCC_CODEX_RESUME_WORDS)).toEqual(RIGHTS)
      const plain = buildCodexSpawn({ sessionId: SID, realmLaunch: { ...realm, env: { ...realm.env, CCC_CODEX_RESUME_WORDS: '["--sandbox","danger-full-access"]' } }, codexOptions: { model: 'gpt-5.5', permissionsPreset: 'default' }, useResumePicker: true })
      note(plain.pickFile)
      // Nothing asked: the list gets no words, and one this app inherited is dropped.
      expect(plain.env.CCC_CODEX_RESUME_WORDS).toBeUndefined()
    })
  })

  it('a start with no conversation to resume carries no permission flag', () => {
    const out = buildCodexSpawn({ sessionId: SID, realmLaunch: linuxLaunch, codexOptions: LEAVING })
    expect(out.args.join(' ')).not.toMatch(/--sandbox|--ask-for-approval|approvals_reviewer/)
  })

  it('nothing is added where nothing is asked, or where the start names a choice of its own', () => {
    withConversation(({ realm, cwd }) => {
      const quiet = buildCodexSpawn({ sessionId: SID, realmLaunch: realm, cwd, codexOptions: { model: 'gpt-5.5', permissionsPreset: 'default' }, resume: { uuid: UUID, cwd } })
      expect(quiet.args).toEqual(['resume', UUID, ...HEAD])
      const named = buildCodexSpawn({ sessionId: SID, realmLaunch: realm, cwd, codexOptions: { ...LEAVING, permissionsPreset: 'unrestricted' }, resume: { uuid: UUID, cwd } })
      expect(named.args.slice(0, 8)).toEqual(['resume', UUID, ...HEAD, '--sandbox', 'danger-full-access', '--ask-for-approval', 'never'])
      expect(named.args.join(' ')).not.toContain('workspace-write')
    })
  })

  it('an exact resume with nothing to add runs without the shared server, by the version', () => {
    withConversation(({ realm, cwd }) => {
      const out = buildCodexSpawn({ sessionId: SID, realmLaunch: realm, cwd, codexOptions: { model: 'gpt-5.5', permissionsPreset: 'default' }, resume: { uuid: UUID, cwd }, codexSandbox: { windows: false, version: '0.179.0' } })
      expect(out.args).toEqual(['resume', UUID, ...HEAD, '--no-daemon'])
    })
  })

  it('the npm launcher\'s cmd.exe line on Windows carries them too', () => {
    withConversation(({ realm, cwd }) => {
      withWin32(() => {
        const out = buildCodexSpawn({ sessionId: SID, realmLaunch: { ...realm, executable: SHIM, env: { ...winEnv, CODEX_HOME: realm.env.CODEX_HOME } }, cwd, codexOptions: LEAVING, resume: { uuid: UUID, cwd }, codexSandbox: { windows: true, version: '0.155.1' } })
        expect(cmdLineWords(out.commandLine!)).toEqual(['resume', UUID, ...RIGHTS, ...HEAD, '-c', 'windows.sandbox=unelevated', '-c', KEY])
      })
    })
  })

  it('on another machine: its resume and its resume list get them, a new conversation does not', () => {
    const helper = { ...RELAY, folder: '/home/dev/.aicc/0123456789abcdef0123456789abcdef/sessions/ag0123456789abcdef0123456789abcd' }
    const base = { codexOptions: LEAVING, reconnect: false, cwd: '/home/dev/proj', settings: null, tools: false }
    const machine = { flavour: 'posix', codex: { path: '/home/dev/.local/bin/codex', version: '0.155.1' } } as never
    expect(codexRemoteArgs({ ...base, conversation: UUID }, helper, machine).slice(0, 10)).toEqual(['resume', UUID, ...RIGHTS, ...HEAD])
    expect(codexRemoteArgs({ ...base, pickConversation: true }, helper, machine).slice(0, 9)).toEqual(['resume', ...RIGHTS, ...HEAD])
    expect(codexRemoteArgs(base, helper, machine).join(' ')).not.toMatch(/--sandbox|--ask-for-approval|approvals_reviewer/)
  })

  it('the window may ask for Standard and for nothing else, and what it asks is kept', () => {
    const ask = (resumePermissions: unknown) => CODEX_SPAWN_PART.parse({ codexOptions: { permissionsPreset: 'default', resumePermissions } }, 'window')
    expect(ask('standard')).toMatchObject({ ok: true, part: { codexOptions: { resumePermissions: 'standard' } } })
    for (const bad of ['unrestricted', 'auto', 'default', '']) expect(ask(bad).ok, bad).toBe(false)
  })
})
