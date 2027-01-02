// P3.10 (rows 43, 46, 47, 63): a Codex launch carries the app's hooks when main
// hands it a hook file (the Hooks gateway on and listening), as a Claude launch
// carries its http hooks in its settings file: the same command for every
// session (Codex's trust of a reviewed hook lasts while it is unchanged), the
// session named by the environment the hook inherits (its id, and the hook
// file's path; never the token). None without a hook file, before the
// forwarder is deployed, or when the command cannot be given safely on the
// launch's route.
// P3.10 round 1: through the npm .cmd shim from a resources folder whose path
// is not a plain word, the launch runs the app's plain-path copy of the
// wrapper under the user's local app data folder, checked before each use
// (V3); the picker is told which conversations other tabs are on, and Codex
// is not (V2). Nothing is started: the node lookup is a fake.
import { describe, it, expect, afterEach, vi } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync, existsSync, renameSync } from 'fs'
import { join, basename, dirname } from 'path'
import { tmpdir } from 'os'

vi.mock('child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('child_process')>()
  return { ...actual, execFile: vi.fn((_f: unknown, a: string[], _o: unknown, cb: (err: Error | null, stdout: string, stderr: string) => void) => { cb(null, String(a[2]).startsWith('which ') ? '/usr/local/bin/node\n' : '__CCC_LOGIN_PATH_BEGIN__/usr/local/bin/node__CCC_LOGIN_PATH_NEXT__/usr/local/bin__CCC_LOGIN_PATH_END__', ''); return { stdin: { end: () => {} } } }), spawn: vi.fn(() => { throw new Error('no real process in this test') }) }
})
// The disk, for the picker route's node lookup on Windows: one fixed node.exe
// (named in the picker launches' PATH below) answers as a file; every other
// path as the real disk answers.
vi.mock('fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs')>()
  return {
    ...actual,
    statSync: vi.fn((p: unknown, o?: unknown) => {
      if (p === 'C:\\ccc-test-only\\nodejs\\node.exe') return { isFile: () => true } as import('fs').Stats
      return (actual.statSync as (a: unknown, b?: unknown) => import('fs').Stats)(p, o)
    }),
    // What a path reads as without following a link, where a case stands one
    // in (a hard link or a link, which this machine is never asked to make).
    lstatSync: vi.fn((p: unknown, o?: unknown) => {
      const stub = (globalThis as any).__mockLstat?.(p)
      if (stub) return stub
      return (actual.lstatSync as (a: unknown, b?: unknown) => import('fs').Stats)(p, o)
    }),
  }
})
vi.mock('../../../../src/main/ipc/setup-handlers', () => ({
  getResourcesDirectory: () => (globalThis as any).__mockResourcesDir ?? '',
  getDataDirectory: () => (globalThis as any).__mockResourcesDir ?? '',
}))
vi.mock('../../../../src/main/conductor-mcp-server', () => ({
  getConductorMcpPort: () => 0,
  mcpSessionToken: () => 'tok',
  issueMcpSessionToken: () => 'tok',
}))
const warns = vi.hoisted(() => [] as string[])
const infos = vi.hoisted(() => [] as string[])
vi.mock('../../../../src/main/debug-logger', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../src/main/debug-logger')>()),
  logWarn: (...a: unknown[]) => { warns.push(a.map(String).join(' ')) },
  logInfo: (...a: unknown[]) => { infos.push(a.map(String).join(' ')) },
}))
// [host] The real logger kept above keeps its log inside the test's own folder, never
// the installed app's (tests/helpers/test-data-dir.ts).
const TEST_DATA = await vi.hoisted(async () => (await import('../../../helpers/test-data-dir')).useTestDataDirectory())
vi.mock('../../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../src/main/config-manager')>()),
  readConfig: () => ({}),
  // The built-in tools switches' checked read: a fresh install, so no
  // settings file on disk decides it.
  readConfigChecked: () => ({ outcome: 'absent', value: null }),
  getConfigDir: () => (globalThis as any).__mockResourcesDir ?? '/cfg',
}))

import { CodexProvider } from '../../../../src/main/providers/codex'
import { codexHookCommand, codexHookConfigArgs, codexPlainWrapperDir, __setCodexLocalAppDataForTests, __resetCodexHookFoldersForTests, prepareCodexHookFolders, CODEX_HOOK_FILE_ENV, CODEX_HOOK_FOLDERS_RETRY_MS } from '../../../../src/main/providers/codex/hooks'
import { codexCmdExeTarget, CODEX_OPEN_ELSEWHERE_ENV, warmNodeExeOnPosix } from '../../../../src/main/providers/codex/spawn'
import { __markScriptFoldersCheckedForTests, __resetScriptFoldersForTests, secureScriptFolders, scriptFoldersDeployed } from '../../../../src/main/script-folders'
import { deployScriptFile } from '../../../../src/main/script-deploy'
import { flatBuild } from '../../../helpers/flat-launch'

// macOS and Linux (2.1.3-beta.5): the picker's node comes from the answer kept by
// the one login-shell question asked off the main thread; the fake answers it.
await warmNodeExeOnPosix({ platform: 'linux' })

const TEST_PREFIX = 'p310-spawn-hooks-'
const made: string[] = []
function tempDir(): string {
  const d = realpathSync.native(mkdtempSync(join(tmpdir(), TEST_PREFIX)))
  made.push(d)
  return d
}
function resources(deploy = true, sub?: string): string {
  const top = tempDir()
  const d = sub ? join(top, sub) : top
  mkdirSync(join(d, 'scripts'), { recursive: true, mode: 0o700 })
  if (deploy) {
    writeFileSync(join(d, 'scripts', 'ccc-codex-hook.js'), '// test copy', { mode: 0o600 })
    writeFileSync(join(d, 'scripts', 'ccc-codex-hook.cmd'), 'rem test copy', { mode: 0o600 })
  }
  ;(globalThis as any).__mockResourcesDir = d
  // As the start does before a launch: the scripts folder made the user's alone.
  __markScriptFoldersCheckedForTests(d)
  return d
}
afterEach(() => {
  vi.useRealTimers()
  __resetScriptFoldersForTests()
  ;(globalThis as any).__mockResourcesDir = undefined
  __setCodexLocalAppDataForTests(null)
  __resetCodexHookFoldersForTests()
  warns.length = 0
  infos.length = 0
  // TEST CLEANUP GUARD: only the folders this test made, by their own prefix, under the temp folder.
  for (const d of made.splice(0)) {
    if (!basename(d).startsWith(TEST_PREFIX) || dirname(d) !== realpathSync.native(tmpdir())) continue
    rmSync(d, { recursive: true, force: true })
  }
})

const exe = process.platform === 'win32' ? 'C:\\codex\\codex.exe' : '/opt/codex/bin/codex'
const launch = { executable: exe, env: { PATH: process.platform === 'win32' ? 'C:\\Windows;C:\\ccc-test-only\\nodejs' : '/usr/bin', CODEX_HOME: '/res/r1', SystemRoot: 'C:\\Windows' }, sessionsDir: '/res/r1/sessions' }
const hookFile = join(tmpdir(), 'codex-hooks', 'ccc-codex-hook-abc', 'hook.json')
const opts = { sessionId: 'sess-1', realmLaunch: launch, codexOptions: { permissionsPreset: 'standard' as const } }
const ID = '019dd000-0001-7000-8000-0000000000c1'
const ID_B = '019dd000-0001-7000-8000-0000000000c2'

/** Round 4: the owner-only rule, answered here: each folder made when missing,
 *  `ok` its verdict. */
function secureWith(ok: boolean) {
  return async (dirs: readonly string[]) => dirs.map((dir) => {
    try { mkdirSync(dir, { mode: 0o700 }) } catch { /* there already */ }
    return { dir, ok, detail: ok ? 'owner-only' : 'not this user\'s alone' }
  })
}

function hookArgs(args: string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < args.length; i++) if (args[i] === '-c' && /^hooks\./.test(args[i + 1] ?? '')) out.push(args[i + 1])
  return out
}
/** The picker, deployed (a stub), so a launch through it is visible. */
function deployPicker(res: string): void {
  writeFileSync(join(res, 'scripts', 'codex-resume-picker.js'), '// stub', { mode: 0o600 })
}
/** A realm in `res` with this conversation's rollout, run in `cwd`. */
function realmWith(res: string, id: string, cwd: string): string {
  const at = new Date(Date.now() - 2 * 24 * 3600 * 1000)
  const sessions = join(res, 'realm', 'sessions')
  const dir = join(sessions, String(at.getUTCFullYear()), String(at.getUTCMonth() + 1).padStart(2, '0'), String(at.getUTCDate()).padStart(2, '0'))
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, `rollout-2026-09-25T10-00-00-${id}.jsonl`), JSON.stringify({ timestamp: at.toISOString(), type: 'session_meta', payload: { id, cwd, cli_version: '0.155.1' } }) + '\n')
  return sessions
}

describe('buildCodexSpawn: the app\'s hooks', () => {
  it('with a hook file: the six hooks, the hook file named in the environment, and hooksInstalled', () => {
    const res = resources()
    const out = flatBuild(new CodexProvider(), { ...opts, codexHooks: { hookFile } })
    const command = codexHookCommand(join(res, 'scripts'), process.platform, false)!
    expect(command).not.toBeNull()
    expect(hookArgs(out.args)).toEqual(hookArgs(codexHookConfigArgs(command)))
    expect(hookArgs(out.args).length).toBe(6)
    expect(out.env[CODEX_HOOK_FILE_ENV]).toBe(hookFile)
    expect(out.env.CLAUDE_MULTI_SESSION_ID).toBe('sess-1')
    expect(out.hooksInstalled).toBe(true)
    // B1F: the hooks are this launch's only app -c entries; the key follows them, once, as its last two arguments.
    expect(out.args.filter((a) => a === 'features.daemon_auto_start=false')).toHaveLength(1)
    expect(out.args.slice(-2)).toEqual(['-c', 'features.daemon_auto_start=false'])
    // The token is never on the command line or in the environment.
    expect(JSON.stringify(out)).not.toMatch(/0f8b6a2c|token/i)
  })

  it('2.1.3-beta.18 (ADR-030 S12): the hook command is the same text for every session (Codex keeps its trust on it), and a hook mode variable the launch inherited is dropped in every spelling: only the session helper gives a held launch its own', () => {
    // The command's text, pinned (a held session changes its launch's environment, never this).
    expect(codexHookCommand('C:\\res\\scripts', 'win32', false)).toBe('C:\\res\\scripts\\ccc-codex-hook.cmd')
    expect(codexHookCommand('C:\\Program Files\\res\\scripts', 'win32', false)).toBe("& 'C:\\Program Files\\res\\scripts\\ccc-codex-hook.cmd'")
    expect(codexHookCommand('/res/scripts', 'linux', false)).toBe("node '/res/scripts/ccc-codex-hook.js'")
    expect(codexHookConfigArgs('C:\\res\\scripts\\ccc-codex-hook.cmd').slice(0, 2)).toEqual(['-c', "hooks.SessionStart=[{hooks=[{type='command',command='C:\\res\\scripts\\ccc-codex-hook.cmd',timeout=10,async=true}]}]"])
    resources()
    const inherited = { AICC_HELPER_PATH: 'C:\\other\\helper\\0.1.0-0123456789ab\\aicc-helper.exe', AICC_HELPER_STORE: 'C:\\other\\helper\\store', aicc_helper_session: 'ag0123456789abcdef0123456789abcd' }
    const out = flatBuild(new CodexProvider(), { ...opts, realmLaunch: { ...launch, env: { ...launch.env, ...inherited } }, codexHooks: { hookFile } })
    expect(out.hooksInstalled).toBe(true)
    expect(Object.keys(out.env).filter((k) => k.toUpperCase().startsWith('AICC_HELPER_'))).toEqual(process.platform === 'win32' ? [] : ['aicc_helper_session'])
    expect(out.env.CLAUDE_MULTI_SESSION_ID).toBe('sess-1')
    expect(out.env[CODEX_HOOK_FILE_ENV]).toBe(hookFile)
  })

  it('without a hook file (the Hooks gateway off or not listening): no hooks, nothing named', () => {
    resources()
    const out = flatBuild(new CodexProvider(), opts)
    expect(hookArgs(out.args)).toEqual([])
    expect(out.env[CODEX_HOOK_FILE_ENV]).toBeUndefined()
    expect(out.hooksInstalled).toBe(false)
  })

  it('before the forwarder is deployed: no hooks (Codex would run a missing command)', () => {
    resources(false)
    const out = flatBuild(new CodexProvider(), { ...opts, codexHooks: { hookFile } })
    expect(hookArgs(out.args)).toEqual([])
    expect(out.env[CODEX_HOOK_FILE_ENV]).toBeUndefined()
    expect(out.hooksInstalled).toBe(false)
  })

  it('a hook file path that is not absolute, or holds a control character, is not handed on', () => {
    resources()
    for (const bad of ['hook.json', `${hookFile}\n`]) {
      const out = flatBuild(new CodexProvider(), { ...opts, codexHooks: { hookFile: bad } })
      expect(out.hooksInstalled, JSON.stringify(bad)).toBe(false)
      expect(out.env[CODEX_HOOK_FILE_ENV]).toBeUndefined()
    }
  })

  it('the resume picker and an exact resume forward the same hooks as a direct launch (round 1, N1: each built as named)', () => {
    const res = resources()
    deployPicker(res)
    const direct = flatBuild(new CodexProvider(), { ...opts, codexHooks: { hookFile } })
    const picker = flatBuild(new CodexProvider(), { ...opts, useResumePicker: true, codexHooks: { hookFile } })
    expect(basename(picker.args[0])).toBe('codex-resume-picker.js')
    expect(hookArgs(picker.args)).toEqual(hookArgs(direct.args))
    expect(picker.hooksInstalled).toBe(true)
    const sessionsDir = realmWith(res, ID, res)
    const exact = flatBuild(new CodexProvider(), { ...opts, realmLaunch: { ...launch, sessionsDir }, resume: { uuid: ID, cwd: res }, codexHooks: { hookFile } })
    expect(exact.resumeId).toBe(ID)
    expect(exact.args.slice(0, 2)).toEqual(['resume', ID])
    expect(hookArgs(exact.args)).toEqual(hookArgs(direct.args))
    expect(exact.hooksInstalled).toBe(true)
  })

  it('round 1 (V2): the picker is told which conversations other tabs are on (ids only, bounded); Codex itself is not', () => {
    const res = resources()
    deployPicker(res)
    const picker = flatBuild(new CodexProvider(), { ...opts, useResumePicker: true, codexOpenElsewhere: [ID, 'not-an-id', ID_B] })
    expect(picker.env[CODEX_OPEN_ELSEWHERE_ENV]).toBe(`${ID},${ID_B}`)
    const none = flatBuild(new CodexProvider(), { ...opts, useResumePicker: true, codexOpenElsewhere: [] })
    expect(none.env[CODEX_OPEN_ELSEWHERE_ENV]).toBeUndefined()
    const direct = flatBuild(new CodexProvider(), { ...opts, codexOpenElsewhere: [ID] })
    expect(direct.env[CODEX_OPEN_ELSEWHERE_ENV]).toBeUndefined()
  })

  it.runIf(process.platform === 'win32')('Windows, through the npm .cmd shim: a plain wrapper path passes cmd.exe; a path with a space gives no hooks, and the launch still starts', () => {
    const res = resources()
    const shim = 'C:\\npm\\codex.cmd'
    const plain = codexHookCommand(join(res, 'scripts'), 'win32', true)
    const out = flatBuild(new CodexProvider(), { ...opts, realmLaunch: { ...launch, executable: shim }, codexHooks: { hookFile } })
    if (plain) {
      expect(out.hooksInstalled).toBe(true)
      expect(() => codexCmdExeTarget(shim, hookArgs(codexHookConfigArgs(plain)).flatMap((a) => ['-c', a]), launch.env)).not.toThrow()
    } else {
      expect(out.hooksInstalled).toBe(false)
    }
    expect(out.commandLine).toBeTruthy()
  })
})

// What a hook event runs is taken only when it is a plain file with one name
// (isPlainScriptFile): the forwarder, and on Windows the wrapper and the
// forwarder it starts from its own folder. Anything else there (a directory,
// a link, a hard link) is refused with a warning naming the file, and the
// launch starts without hooks. Mutation to prove this can fail: take the
// target whenever fs.statSync(target).isFile() holds (it follows a link,
// counts no other name, and on Windows reads the wrapper only).
describe('the hook command runs only plain files with one name', () => {
  const HOOK_REFUSED = /for the app's hooks is not a plain file with one name/
  /** How a stand-in reads, without following a link. */
  const standIn = (isFile: boolean, nlink: number) => ({ isFile: () => isFile, isSymbolicLink: () => !isFile, isDirectory: () => false, nlink, mode: isFile ? 0o100600 : 0o120777 })
  /** What a hook event runs, by platform: the forwarder, and on Windows the wrapper too. */
  const runs = (res: string): string[] => [join(res, 'scripts', 'ccc-codex-hook.js'), ...(process.platform === 'win32' ? [join(res, 'scripts', 'ccc-codex-hook.cmd')] : [])]
  afterEach(() => { delete (globalThis as any).__mockLstat })

  it('a directory holding index.js at the forwarder, beside a plain wrapper: no hooks, and one warning naming the file', () => {
    const res = resources(false)
    writeFileSync(join(res, 'scripts', 'ccc-codex-hook.cmd'), 'rem test copy', { mode: 0o600 })
    mkdirSync(join(res, 'scripts', 'ccc-codex-hook.js'))
    writeFileSync(join(res, 'scripts', 'ccc-codex-hook.js', 'index.js'), '// not the app\'s')
    const out = flatBuild(new CodexProvider(), { ...opts, codexHooks: { hookFile } })
    expect(out.hooksInstalled).toBe(false)
    expect(hookArgs(out.args)).toEqual([])
    expect(out.env[CODEX_HOOK_FILE_ENV]).toBeUndefined()
    const said = warns.filter((w) => HOOK_REFUSED.test(w))
    expect(said).toHaveLength(1)
    expect(said[0]).toContain('ccc-codex-hook.js')
    // The launch check's own words (checkDeployedScript), since on macOS and
    // Linux a file that is not this user's, or that others may write to, is refused here too.
    expect(said[0]).toContain('is not a plain file with one name that only this user can change; this launch starts without hooks')
    expect(said[0]).not.toContain(res)
  })

  it('a file with another name (a hard link) at any of them: no hooks, and a warning naming it', () => {
    const res = resources(true)
    for (const p of runs(res)) {
      warns.length = 0
      ;(globalThis as any).__mockLstat = (q: unknown) => (q === p ? standIn(true, 2) : null)
      const out = flatBuild(new CodexProvider(), { ...opts, codexHooks: { hookFile } })
      expect(out.hooksInstalled, basename(p)).toBe(false)
      expect(hookArgs(out.args)).toEqual([])
      expect(warns.filter((w) => HOOK_REFUSED.test(w) && w.includes(basename(p)))).toHaveLength(1)
    }
  })

  it('a link at any of them: no hooks, and a warning naming it', () => {
    const res = resources(true)
    for (const p of runs(res)) {
      warns.length = 0
      ;(globalThis as any).__mockLstat = (q: unknown) => (q === p ? standIn(false, 1) : null)
      const out = flatBuild(new CodexProvider(), { ...opts, codexHooks: { hookFile } })
      expect(out.hooksInstalled, basename(p)).toBe(false)
      expect(warns.filter((w) => HOOK_REFUSED.test(w) && w.includes(basename(p)))).toHaveLength(1)
    }
  })

  it('plain files with one name: hooks, and nothing said; nothing deployed: no hooks, and nothing said either', () => {
    resources(true)
    expect(flatBuild(new CodexProvider(), { ...opts, codexHooks: { hookFile } }).hooksInstalled).toBe(true)
    resources(false)
    expect(flatBuild(new CodexProvider(), { ...opts, codexHooks: { hookFile } }).hooksInstalled).toBe(false)
    expect(warns.filter((w) => HOOK_REFUSED.test(w))).toEqual([])
  })

  it.runIf(process.platform === 'win32')('Windows: a plain wrapper with no forwarder beside it gives no hooks (the wrapper would start nothing of the app\'s)', () => {
    const res = resources(false)
    writeFileSync(join(res, 'scripts', 'ccc-codex-hook.cmd'), 'rem test copy', { mode: 0o600 })
    const out = flatBuild(new CodexProvider(), { ...opts, codexHooks: { hookFile } })
    expect(out.hooksInstalled).toBe(false)
    expect(warns.filter((w) => HOOK_REFUSED.test(w))).toEqual([])
  })
})

// The hooks run only from the scripts folder the start made the user's alone
// in this run (script-folders.ts): the forwarder and its wrapper run from
// there, and the npm shim route's plain-path copies are judged against its
// bytes. Mutation to prove this can fail: drop the folder check in
// buildCodexSpawnCommand.
describe('the hook command runs only from the scripts folder made the user\'s alone in this run', () => {
  const FOLDER_REFUSED = /the scripts folder in the resources folder (was not made this user's alone in this run|is not the folder made this user's alone in this run); this launch starts without hooks/

  it('the start never checked it: no hooks, nothing named, and one warning naming the folder, never its path', () => {
    const res = resources(true)
    __resetScriptFoldersForTests()
    const out = flatBuild(new CodexProvider(), { ...opts, codexHooks: { hookFile } })
    expect(out.hooksInstalled).toBe(false)
    expect(hookArgs(out.args)).toEqual([])
    expect(out.env[CODEX_HOOK_FILE_ENV]).toBeUndefined()
    const said = warns.filter((w) => FOLDER_REFUSED.test(w))
    expect(said).toHaveLength(1)
    expect(said[0]).not.toContain(res)
  })

  it('the owner-only rule refused it at start: no hooks, and one warning', async () => {
    const res = resources(true)
    await secureScriptFolders(res, async (dirs) => dirs.map((dir) => ({ dir, ok: false, detail: 'not owner-only' })))
    scriptFoldersDeployed()
    warns.length = 0
    const out = flatBuild(new CodexProvider(), { ...opts, codexHooks: { hookFile } })
    expect(out.hooksInstalled).toBe(false)
    expect(warns.filter((w) => FOLDER_REFUSED.test(w))).toHaveLength(1)
  })

  it('the rule passed it at start: hooks, and nothing said', async () => {
    const res = resources(true)
    await secureScriptFolders(res, async (dirs) => dirs.map((dir) => ({ dir, ok: true })))
    scriptFoldersDeployed()
    warns.length = 0
    expect(flatBuild(new CodexProvider(), { ...opts, codexHooks: { hookFile } }).hooksInstalled).toBe(true)
    expect(warns.filter((w) => FOLDER_REFUSED.test(w))).toEqual([])
  })

  // Nor when this run's deploy could not bring the forwarder, or on Windows
  // its wrapper, up to date (script-deploy.ts deployFailedThisRun). A source
  // that cannot be read (a folder) fails the deploy, as a copy that cannot be
  // replaced does. Mutations to prove this can fail: drop that check in
  // buildCodexSpawnCommand; check the forwarder only.
  const HOOK_STALE = (name: string) => `${name} for the app's hooks could not be brought up to date this run; this launch starts without hooks`
  it('the forwarder\'s deploy failed this run: no hooks, and one warning naming the file, never its path', () => {
    const res = resources(true)
    mkdirSync(join(res, 'a-folder.js'))
    expect(() => deployScriptFile(join(res, 'a-folder.js'), join(res, 'scripts', 'ccc-codex-hook.js'))).toThrow()
    warns.length = 0
    const out = flatBuild(new CodexProvider(), { ...opts, codexHooks: { hookFile } })
    expect(out.hooksInstalled).toBe(false)
    expect(hookArgs(out.args)).toEqual([])
    const said = warns.filter((w) => w.includes(HOOK_STALE('ccc-codex-hook.js')))
    expect(said).toHaveLength(1)
    expect(said[0]).not.toContain(res)
  })

  it.runIf(process.platform === 'win32')('the wrapper\'s deploy failed this run: no hooks, and one warning naming it', () => {
    const res = resources(true)
    mkdirSync(join(res, 'a-folder.cmd'))
    expect(() => deployScriptFile(join(res, 'a-folder.cmd'), join(res, 'scripts', 'ccc-codex-hook.cmd'))).toThrow()
    warns.length = 0
    const out = flatBuild(new CodexProvider(), { ...opts, codexHooks: { hookFile } })
    expect(out.hooksInstalled).toBe(false)
    expect(warns.filter((w) => w.includes(HOOK_STALE('ccc-codex-hook.cmd')))).toHaveLength(1)
  })

  it('another folder put at its path since the check: no hooks, and one warning', () => {
    const res = resources(true)
    renameSync(join(res, 'scripts'), join(res, 'scripts-checked'))
    mkdirSync(join(res, 'scripts'), { mode: 0o700 })
    writeFileSync(join(res, 'scripts', 'ccc-codex-hook.js'), '// test copy', { mode: 0o600 })
    writeFileSync(join(res, 'scripts', 'ccc-codex-hook.cmd'), 'rem test copy', { mode: 0o600 })
    const out = flatBuild(new CodexProvider(), { ...opts, codexHooks: { hookFile } })
    expect(out.hooksInstalled).toBe(false)
    expect(warns.filter((w) => FOLDER_REFUSED.test(w))).toHaveLength(1)
  })

  it.runIf(process.platform === 'win32')('the npm shim route: the staged plain-path copy is not run either while the scripts folder is not the user\'s alone', async (ctx) => {
    const res = resources(true, 'AI Code Conductor')
    const lad = tempDir()
    __setCodexLocalAppDataForTests(lad)
    if (!codexPlainWrapperDir(lad, res)) { ctx.skip(); return }
    const viaShim = () => flatBuild(new CodexProvider(), { ...opts, realmLaunch: { ...launch, executable: 'C:\\npm\\codex.cmd' }, codexHooks: { hookFile } })
    expect(await new CodexProvider().prepareHookFolders(res, secureWith(true))).toBe(true)
    expect(viaShim().hooksInstalled).toBe(true)
    __resetScriptFoldersForTests()
    warns.length = 0
    expect(viaShim().hooksInstalled).toBe(false)
    expect(warns.filter((w) => FOLDER_REFUSED.test(w))).toHaveLength(1)
  })
})

describe('round 1 (V3): the npm shim route from a resources folder with a space', () => {
  it.runIf(process.platform === 'win32')('runs the plain-path copy under the local app data folder once staged and checked; a changed copy, none staged, or a spaced local app data folder gives no hooks; a direct launch keeps PowerShell\'s call', async (ctx) => {
    const res = resources(true, 'AI Code Conductor')
    const lad = tempDir()
    __setCodexLocalAppDataForTests(lad)
    const plainDir = codexPlainWrapperDir(lad, res)
    // Where this host's test folders have no plain-word path there is nothing to show.
    if (!plainDir) { ctx.skip(); return }
    const shim = 'C:\\npm\\codex.cmd'
    const viaShim = () => flatBuild(new CodexProvider(), { ...opts, realmLaunch: { ...launch, executable: shim }, codexHooks: { hookFile } })
    // Not staged yet: no hooks, and the launch still starts.
    const before = viaShim()
    expect(before.hooksInstalled).toBe(false)
    expect(before.commandLine).toBeTruthy()
    expect(await new CodexProvider().prepareHookFolders(res, secureWith(true))).toBe(true)
    const out = viaShim()
    expect(out.hooksInstalled).toBe(true)
    const command = join(plainDir, 'ccc-codex-hook.cmd')
    expect(out.commandLine).toContain(`command='${command}'`)
    expect(out.commandLine).not.toContain('AI Code Conductor')
    expect(out.env[CODEX_HOOK_FILE_ENV]).toBe(hookFile)
    // A copy changed since it was staged is never run.
    writeFileSync(join(plainDir, 'ccc-codex-hook.cmd'), 'rem someone else')
    expect(viaShim().hooksInstalled).toBe(false)
    // A local app data folder whose path has a space: no plain copy, no hooks.
    __setCodexLocalAppDataForTests(join(lad, 'Riley Smith'))
    expect(viaShim().hooksInstalled).toBe(false)
    // A direct launch from the spaced resources folder is PowerShell's call of its own path, as before.
    const direct = flatBuild(new CodexProvider(), { ...opts, codexHooks: { hookFile } })
    expect(direct.hooksInstalled).toBe(true)
    expect(hookArgs(direct.args)).toEqual(hookArgs(codexHookConfigArgs(`& '${join(res, 'scripts', 'ccc-codex-hook.cmd')}'`)))
  })

  // #876: an npm install now starts as node with the package's entry, yet its
  // hook command stays the one it had through cmd.exe (Codex asks the user to
  // review a hook again when its command changes). Mutation to prove this can
  // fail: choose the command by how Codex is started, not by what was found.
  it.runIf(process.platform === 'win32')('an npm install, started as node with the entry, keeps the hook command of the cmd.exe line: the plain-path copy', async (ctx) => {
    const res = resources(true, 'AI Code Conductor')
    const lad = tempDir()
    __setCodexLocalAppDataForTests(lad)
    const plainDir = codexPlainWrapperDir(lad, res)
    if (!plainDir) { ctx.skip(); return }
    expect(await new CodexProvider().prepareHookFolders(res, secureWith(true))).toBe(true)
    // A whole npm install: the launcher npm 7 and later writes, node beside it, the package it points at.
    const npm = tempDir()
    const pkg = join(npm, 'node_modules', '@openai', 'codex')
    mkdirSync(join(pkg, 'bin'), { recursive: true })
    writeFileSync(join(npm, 'codex.cmd'), [
      '@ECHO off', 'GOTO start', ':find_dp0', 'SET dp0=%~dp0', 'EXIT /b', ':start', 'SETLOCAL', 'CALL :find_dp0', '',
      'IF EXIST "%dp0%\\node.exe" (', '  SET "_prog=%dp0%\\node.exe"', ') ELSE (', '  SET "_prog=node"', '  SET PATHEXT=%PATHEXT:;.JS;=;%', ')', '',
      'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*', '',
    ].join('\r\n'))
    writeFileSync(join(npm, 'node.exe'), 'MZ')
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: '@openai/codex', bin: { codex: 'bin/codex.js' } }))
    writeFileSync(join(pkg, 'bin', 'codex.js'), '// codex')
    const build = (executable: string) => flatBuild(new CodexProvider(), { ...opts, realmLaunch: { ...launch, executable }, codexHooks: { hookFile } })
    const out = build(join(npm, 'codex.cmd'))
    expect([out.cmd, out.args[0], out.commandLine]).toEqual([join(npm, 'node.exe'), join(pkg, 'bin', 'codex.js'), undefined])
    const command = join(plainDir, 'ccc-codex-hook.cmd')
    expect(out.hooksInstalled).toBe(true)
    expect(hookArgs(out.args)).toEqual(hookArgs(codexHookConfigArgs(command)))
    // A codex.cmd the app does not read still starts through cmd.exe, with that same command on its line.
    expect(build('C:\\npm\\codex.cmd').commandLine).toContain(`command='${command}'`)
  })
})

describe('round 2 (R7): a plain-path copy that could not be made is said', () => {
  it.runIf(process.platform === 'win32')('the preparation logs it, and the shim route then has no hooks', async (ctx) => {
    const res = resources(true, 'AI Code Conductor')
    const lad = tempDir()
    __setCodexLocalAppDataForTests(lad)
    if (!codexPlainWrapperDir(lad, res)) { ctx.skip(); return }
    // The owner-only rule does not take: nothing staged, and it says so.
    await new CodexProvider().prepareHookFolders(res, secureWith(false))
    expect(warns.some((w) => /plain-path copy of the hook wrapper could not be made/.test(w))).toBe(true)
    const out = flatBuild(new CodexProvider(), { ...opts, realmLaunch: { ...launch, executable: 'C:\\npm\\codex.cmd' }, codexHooks: { hookFile } })
    expect(out.hooksInstalled).toBe(false)
    // A local app data folder whose path is not a plain word: said too.
    warns.length = 0
    __resetCodexHookFoldersForTests()
    __setCodexLocalAppDataForTests(join(lad, 'Riley Smith'))
    await new CodexProvider().prepareHookFolders(res, secureWith(true))
    expect(warns.some((w) => /is not a plain word/.test(w))).toBe(true)
  })
})

// beta.35 (CXSB round 5, NIT 3): the owner-only rule says `timedOut` on a call
// it ended at its time limit (a slow start of Windows PowerShell: 30 s and more
// on a CI runner, run 48822382732). That call read nothing of the folders, so
// it is asked once more, and a second such answer is no verdict on their rights
// either: said as the time limit, never as the folder not being this user's
// alone. Mutations to prove these can fail: no second ask; a second ask on any
// refusal; a second ask on some folders timing out, not every one; a second
// time-out said as a refusal.
describe('beta.35 (CXSB round 5): a hook-folder check the rule ended at its time limit is asked once more, never said as a refusal of the folders', () => {
  const ranOut = (dirs: readonly string[]) => dirs.map((dir) => ({ dir, ok: false, detail: 'the rights could not be set or read (Command failed: killed)', timedOut: true }))
  /** A rule answered by call number: `answers[i]` for the i-th call (the last one repeats). */
  const byCall = (...answers: Array<(dirs: readonly string[]) => Array<{ dir: string; ok: boolean; detail?: string; timedOut?: boolean }>>) => {
    const calls: string[][] = []
    const rule = async (dirs: readonly string[]) => {
      calls.push([...dirs])
      return answers[Math.min(calls.length, answers.length) - 1](dirs)
    }
    return { rule, calls }
  }
  const passing = (dirs: readonly string[]) => dirs.map((dir) => {
    try { mkdirSync(dir, { mode: 0o700 }) } catch { /* there already */ }
    return { dir, ok: true, detail: 'owner-only' }
  })
  const hooksWarnings = () => warns.filter((w) => /\[codex\] hooks:/.test(w))

  it('the first call ran out and the second passes: asked twice, the hook root ready, nothing warned, the second ask said', async () => {
    const res = resources(true)
    const r = byCall(ranOut, passing)
    expect(await new CodexProvider().prepareHookFolders(res, r.rule)).toBe(true)
    expect(r.calls).toHaveLength(2)
    expect(r.calls[1]).toEqual(r.calls[0])
    expect(hooksWarnings()).toEqual([])
    expect(infos.filter((w) => /\[codex\] hooks: the owner-only check of the hook folders ran past its time limit, so it was asked once more/.test(w))).toHaveLength(1)
  })

  it('both calls ran out: no hook root, asked twice, said as the time limit once and never as the folder not being this user\'s alone', async () => {
    const res = resources(true)
    const r = byCall(ranOut, ranOut)
    expect(await new CodexProvider().prepareHookFolders(res, r.rule)).toBe(false)
    expect(r.calls).toHaveLength(2)
    expect(hooksWarnings()).toHaveLength(1)
    expect(hooksWarnings()[0]).toMatch(/ran past its time limit twice, so Codex sessions get no hooks for now/)
    expect(warns.join('\n')).not.toMatch(/this user alone owns/)
    expect(warns.join('\n')).not.toMatch(/Command failed/)
    // Within the retry wait the same failure is the answer, and nothing more is asked or said.
    warns.length = 0
    expect(await new CodexProvider().prepareHookFolders(res, r.rule)).toBe(false)
    expect(r.calls).toHaveLength(2)
    expect(warns).toEqual([])
  })

  it.runIf(process.platform === 'win32')('with a plain-path copy to make (the resources folder\'s path has a space): two time-outs are said once, as the time limit, and the copy is not blamed on the rights', async (ctx) => {
    const res = resources(true, 'AI Code Conductor')
    const lad = tempDir()
    __setCodexLocalAppDataForTests(lad)
    if (!codexPlainWrapperDir(lad, res)) { ctx.skip(); return }
    expect(await new CodexProvider().prepareHookFolders(res, byCall(ranOut, ranOut).rule)).toBe(false)
    expect(hooksWarnings()).toHaveLength(1)
    expect(hooksWarnings()[0]).toMatch(/ran past its time limit twice/)
    expect(warns.some((w) => /plain-path copy of the hook wrapper could not be made/.test(w))).toBe(false)
  })

  it('the outcome says it: askedAgain after one time-out, and timedOut with the one detail after two', async () => {
    const data = tempDir()
    const scripts = tempDir()
    const plan = { dataDir: data, scriptsDir: scripts, plainDir: null }
    const once = await prepareCodexHookFolders(plan, byCall(ranOut, passing).rule)
    expect(once).toMatchObject({ root: true, ran: true, askedAgain: true })
    expect(once.timedOut).toBeUndefined()
    __resetCodexHookFoldersForTests()
    const twice = await prepareCodexHookFolders(plan, byCall(ranOut, ranOut).rule)
    expect(twice).toMatchObject({ root: false, ran: true, askedAgain: true, timedOut: true })
    expect(twice.detail).toEqual(['the owner-only check ran past its time limit twice, so it read nothing of the folders'])
  })

  it('a refusal that is no time-out is asked once, in the old words; an answer for another folder, or a pass, in the call is no time-out either', async () => {
    const data = tempDir()
    const scripts = tempDir()
    const plan = { dataDir: data, scriptsDir: scripts, plainDir: null }
    const refused = byCall((dirs) => dirs.map((dir) => ({ dir, ok: false, detail: 'not this user\'s alone' })))
    const out = await prepareCodexHookFolders(plan, refused.rule)
    expect(refused.calls).toHaveLength(1)
    expect(out.askedAgain).toBeUndefined()
    expect(out.timedOut).toBeUndefined()
    expect(out.detail.join(' ')).toContain('not this user\'s alone')
    __resetCodexHookFoldersForTests()
    const other = byCall((dirs) => dirs.map(() => ({ dir: 'another', ok: false, timedOut: true })))
    expect((await prepareCodexHookFolders(plan, other.rule)).askedAgain).toBeUndefined()
    expect(other.calls).toHaveLength(1)
    __resetCodexHookFoldersForTests()
    const passed = byCall((dirs) => dirs.map((dir) => ({ dir, ok: true, timedOut: true })))
    expect((await prepareCodexHookFolders(plan, passed.rule)).askedAgain).toBeUndefined()
    expect(passed.calls).toHaveLength(1)
  })

  it('some of the folders timing out is no call ended by its limit: asked once, each in its own words', async () => {
    const data = tempDir()
    const scripts = tempDir()
    const plain = join(tempDir(), 'base', 'plain')
    const plan = { dataDir: data, scriptsDir: scripts, plainDir: plain }
    const mixed = byCall((dirs) => dirs.map((dir, i) => (i === 1 ? { dir, ok: true, detail: 'owner-only' } : { dir, ok: false, detail: 'the rights could not be set or read (killed)', timedOut: true })))
    const out = await prepareCodexHookFolders(plan, mixed.rule)
    expect(mixed.calls).toHaveLength(1)
    expect(mixed.calls[0]).toHaveLength(3)
    expect(out.askedAgain).toBeUndefined()
    expect(out.timedOut).toBeUndefined()
    expect(out.detail).toHaveLength(2)
    // An answer for the first folder alone is no answer for each folder, timed out or not.
    __resetCodexHookFoldersForTests()
    const short = byCall((dirs) => ranOut(dirs.slice(0, 1)))
    expect((await prepareCodexHookFolders(plan, short.rule)).askedAgain).toBeUndefined()
    expect(short.calls).toHaveLength(1)
  })
})

// Round 4 (P1, P2): the hook folders are prepared asynchronously (only while
// Codex is on, src/main/codex-hook-folders.ts); a launch uses them only once
// prepared, and a folder the rule cannot make this user's alone means no hooks.
describe('round 4: hook folders that are not ready, or not this user\'s alone, give no hooks, and say so', () => {
  it('a launch before any preparation starts without hooks, said', () => {
    resources(true)
    expect(new CodexProvider().prepareSessionHooks('sess-1', 51234, '0f8b6a2c-1d3e-4f50-9a61-7b2c3d4e5f60')).toBeNull()
    expect(warns.some((w) => /no hook folder for sess-1/.test(w))).toBe(true)
  })

  it('at the preparation and at a launch; once prepared, hooks and nothing said', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const res = resources(true)
    mkdirSync(join(res, 'codex-hooks'))
    expect(await new CodexProvider().prepareHookFolders(res, secureWith(false))).toBe(false)
    expect(warns.some((w) => /the hook folder in the data folder is not a real folder that this user alone owns/.test(w))).toBe(true)
    warns.length = 0
    expect(new CodexProvider().prepareSessionHooks('sess-1', 51234, '0f8b6a2c-1d3e-4f50-9a61-7b2c3d4e5f60')).toBeNull()
    expect(warns.some((w) => /no hook folder for sess-1/.test(w))).toBe(true)
    // Round 5 (G3): within the retry wait the failure is the answer, and nothing more is said.
    warns.length = 0
    expect(await new CodexProvider().prepareHookFolders(res, secureWith(true))).toBe(false)
    expect(warns).toEqual([])
    // Past it, made the user's: hooks, and nothing said.
    vi.setSystemTime(Date.now() + CODEX_HOOK_FOLDERS_RETRY_MS)
    expect(await new CodexProvider().prepareHookFolders(res, secureWith(true))).toBe(true)
    vi.useRealTimers()
    const h = new CodexProvider().prepareSessionHooks('sess-1', 51234, '0f8b6a2c-1d3e-4f50-9a61-7b2c3d4e5f60')
    expect(h).not.toBeNull()
    h?.dispose()
    expect(warns).toEqual([])
  })

  it('the deploy copies the scripts only: it makes no hook folder and prepares nothing', async () => {
    const res = resources(false)
    await new CodexProvider().deployResumePickerScript(res)
    expect(existsSync(join(res, 'codex-hooks'))).toBe(false)
    expect(new CodexProvider().prepareSessionHooks('sess-1', 51234, '0f8b6a2c-1d3e-4f50-9a61-7b2c3d4e5f60')).toBeNull()
  })
})

describe("the test's own log folder", () => {
  it("[host] the real logger keeps its log inside the test's own folder", async () => {
    const { getLogDir } = await import('../../../../src/main/debug-logger')
    expect(getLogDir()).toBe(join(TEST_DATA, 'debug'))
  })
})
