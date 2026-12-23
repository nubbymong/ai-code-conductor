/**
 * #876: Codex from npm is started by its own program (node with the package's
 * entry), never through a cmd.exe line, so a held session's Conductor tools go
 * through its holder and an app update keeps it, as for codex.exe
 * (src/main/providers/codex/codex-start.ts).
 *
 * The installs are made up and live under C:\ccc-test-only, which only this
 * file's fs stand-in answers, so nothing of the host's installs is read and the
 * test says the same on every system. The launches are the real builder's, the
 * relay form the real one, and the update's rule the real manager's, over the
 * fake holder. Nothing is started.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { basename, dirname, join } from 'path'

const disk = vi.hoisted(() => new Map<string, string>())
vi.mock('fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs')>()
  const mine = (p: unknown): p is string => typeof p === 'string' && p.startsWith('C:\\ccc-test-only\\')
  const missing = () => Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
  return {
    ...actual,
    statSync: ((p: unknown, o?: unknown) => {
      if (!mine(p)) return (actual.statSync as (a: unknown, b?: unknown) => unknown)(p, o)
      const text = disk.get(p)
      if (text === undefined) throw missing()
      return { isFile: () => true, size: Buffer.byteLength(text) }
    }) as typeof actual.statSync,
    readFileSync: ((p: unknown, o?: unknown) => {
      if (!mine(p)) return (actual.readFileSync as (a: unknown, b?: unknown) => unknown)(p, o)
      const text = disk.get(p)
      if (text === undefined) throw missing()
      return text
    }) as typeof actual.readFileSync,
  }
})
vi.mock('node-pty', () => ({ spawn: vi.fn() }))
vi.mock('child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('child_process')>()),
  execSync: vi.fn(() => { throw new Error('nothing is started here') }),
}))
vi.mock('../../../../src/main/ipc/setup-handlers', () => ({
  getResourcesDirectory: () => (globalThis as { __keptRes?: string }).__keptRes ?? '',
  getDataDirectory: () => '',
}))
vi.mock('../../../../src/main/conductor-mcp-server', () => ({
  getConductorMcpPort: () => 19333,
  issueMcpSessionToken: (sessionId: string) => `tok-${sessionId}`,
}))
vi.mock('../../../../src/main/conductor-tools-switch', () => ({ readConductorToolSwitches: () => ({ master: true, switches: {} }) }))
vi.mock('../../../../src/main/config-manager', () => ({
  readConfig: () => ({}),
  readConfigChecked: () => ({ outcome: 'absent', value: null }),
  getConfigDir: () => '/cfg',
}))
vi.mock('../../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../../src/main/providers/codex/rollout-lookup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../src/main/providers/codex/rollout-lookup')>()),
  resolveCodexResume: () => ({ resumeId: '019dd000-0001-7000-8000-0000000000c1', cwd: 'C:\\ccc-test-only\\work', cwdMismatch: false, path: 'C:\\ccc-test-only\\rollout.jsonl' }),
}))

import { CodexProvider } from '../../../../src/main/providers/codex'
import { codexStartOf } from '../../../../src/main/providers/codex/codex-start'
import { codexHeldToolLaunch } from '../../../../src/main/providers/codex/held-tool-launch'
import { __markScriptFoldersCheckedForTests } from '../../../../src/main/script-folders'
import { SessionHelperManager, setSessionHelper, spawnAgentPty } from '../../../../src/main/session-helper/manager'
import { heldAgentSessionId } from '../../../../src/main/session-helper/protocol'
import { FakeHelper, type FakeHolder } from '../../main/session-helper-fake-holder'
import { flatBuild } from '../../../helpers/flat-launch'

const ROOT = 'C:\\ccc-test-only'
const ON_PATH = `${ROOT}\\nodejs\\node.exe`
const lines = (...l: string[]) => l.join('\r\n') + '\r\n'
const ENTRY = 'node_modules\\@openai\\codex\\bin\\codex.js'

/** The launcher npm 7 and later writes. */
const npmLauncher = (t: string) => lines(
  '@ECHO off', 'GOTO start', ':find_dp0', 'SET dp0=%~dp0', 'EXIT /b', ':start', 'SETLOCAL', 'CALL :find_dp0', '',
  'IF EXIST "%dp0%\\node.exe" (', '  SET "_prog=%dp0%\\node.exe"', ') ELSE (', '  SET "_prog=node"', '  SET PATHEXT=%PATHEXT:;.JS;=;%', ')', '',
  `endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\${t}" %*`,
)
/** Yarn's and older npm's. */
const yarnLauncher = (t: string) => lines(
  '@IF EXIST "%~dp0\\node.exe" (', `  "%~dp0\\node.exe"  "%~dp0\\${t}" %*`, ') ELSE (',
  '  @SETLOCAL', '  @SET PATHEXT=%PATHEXT:;.JS;=;%', `  node  "%~dp0\\${t}" %*`, ')',
)
/** pnpm's, with its NODE_PATH block. */
const pnpmLauncher = (t: string, nodePath: string) => lines(
  '@SETLOCAL', '@IF NOT DEFINED NODE_PATH (', `  @SET "NODE_PATH=${nodePath}"`, ') ELSE (', `  @SET "NODE_PATH=${nodePath};%NODE_PATH%"`, ')',
  '@IF EXIST "%~dp0\\node.exe" (', `  "%~dp0\\node.exe"  "%~dp0\\${t}" %*`, ') ELSE (', '  @SET PATHEXT=%PATHEXT:;.JS;=;%', `  node  "%~dp0\\${t}" %*`, ')',
)

/** Put a launcher, and the package it points at, on the made-up disk. */
function install(shim: string, text: string, at = ENTRY, pkg: unknown = { name: '@openai/codex', bin: { codex: 'bin/codex.js' } }): string {
  const script = `${dirname_(shim)}\\${at}`
  disk.set(shim, text)
  disk.set(script, '// codex')
  disk.set(`${dirname_(dirname_(script))}\\package.json`, JSON.stringify(pkg))
  return script
}
const dirname_ = (p: string) => p.slice(0, p.lastIndexOf('\\'))

const NPM = `${ROOT}\\Users\\u\\AppData\\Roaming\\npm`
const SPACED = `${ROOT}\\my tools\\npm prefix`
const PNPM = `${ROOT}\\pnpm`
const PNPM_ENTRY = `global\\5\\${ENTRY}`

interface Way { name: string; executable: string; setup: () => void; /** node's script, or null for codex.exe itself; 'cmd' for a launcher kept on the cmd.exe line. */ script: string | null | 'cmd'; node?: string }
const WAYS: Way[] = [
  { name: 'npm, installed for the user', executable: `${NPM}\\codex.cmd`, setup: () => { install(`${NPM}\\codex.cmd`, npmLauncher(ENTRY)) }, script: `${NPM}\\${ENTRY}`, node: ON_PATH },
  { name: 'npm with its own prefix, a space in the path, node beside it', executable: `${SPACED}\\codex.cmd`, setup: () => { install(`${SPACED}\\codex.cmd`, npmLauncher(ENTRY)); disk.set(`${SPACED}\\node.exe`, 'MZ') }, script: `${SPACED}\\${ENTRY}`, node: `${SPACED}\\node.exe` },
  { name: 'yarn, or an older npm', executable: `${NPM}\\codex.cmd`, setup: () => { install(`${NPM}\\codex.cmd`, yarnLauncher(ENTRY)) }, script: `${NPM}\\${ENTRY}`, node: ON_PATH },
  { name: 'pnpm', executable: `${PNPM}\\codex.cmd`, setup: () => { install(`${PNPM}\\codex.cmd`, pnpmLauncher(PNPM_ENTRY, `${PNPM}\\global\\5\\node_modules`), PNPM_ENTRY) }, script: `${PNPM}\\${PNPM_ENTRY}`, node: ON_PATH },
  { name: 'the standalone codex.exe', executable: `${ROOT}\\codex\\codex.exe`, setup: () => { disk.set(`${ROOT}\\codex\\codex.exe`, 'MZ') }, script: null },
  { name: 'a wrapper of the user\'s own', executable: `${NPM}\\codex.cmd`, setup: () => { install(`${NPM}\\codex.cmd`, lines('@echo off', '"%~dp0\\codex-real.exe" %*')) }, script: 'cmd' },
  { name: 'Volta\'s shim', executable: `${NPM}\\codex.cmd`, setup: () => { install(`${NPM}\\codex.cmd`, lines('@echo off', 'volta run %~n0 %*')) }, script: 'cmd' },
]
const KINDS = ['fresh', 'exact resume', 'resume list'] as const

const ENV = { SystemRoot: 'C:\\Windows', CODEX_HOME: `${ROOT}\\realm`, PATH: `${ROOT}\\nodejs` }
let res = ''
const made: string[] = []

function onWindows<T>(fn: () => T): T {
  const was = Object.getOwnPropertyDescriptor(process, 'platform')!
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
  try { return fn() } finally { Object.defineProperty(process, 'platform', was) }
}

function built(executable: string, kind: (typeof KINDS)[number], sessionId: string, env: Record<string, string> = ENV) {
  const out = onWindows(() => flatBuild(new CodexProvider(), {
    sessionId,
    cwd: `${ROOT}\\work`,
    realmLaunch: { executable, env, sessionsDir: `${ROOT}\\realm\\sessions` },
    codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' },
    ...(kind === 'exact resume' ? { resume: { uuid: '019dd000-0001-7000-8000-0000000000c1', cwd: `${ROOT}\\work` } } : {}),
    ...(kind === 'resume list' ? { useResumePicker: true } : {}),
  } as never))
  if (out.pickFile && /^ccc-codex-pick-/.test(basename(dirname(out.pickFile))) && dirname(dirname(out.pickFile)) === tmpdir()) made.push(dirname(out.pickFile))
  return out
}

beforeAll(() => {
  res = mkdtempSync(join(tmpdir(), 'ccc-npm-kept-'))
  mkdirSync(join(res, 'scripts'), { recursive: true, mode: 0o700 })
  writeFileSync(join(res, 'scripts', 'codex-resume-picker.js'), '// stub', { mode: 0o600 })
  __markScriptFoldersCheckedForTests(res)
  ;(globalThis as { __keptRes?: string }).__keptRes = res
})
afterAll(() => {
  delete (globalThis as { __keptRes?: string }).__keptRes
  for (const d of [res, ...made]) rmSync(d, { recursive: true, force: true })
})
beforeEach(() => { disk.clear(); disk.set(ON_PATH, 'MZ') })

describe('how a found Codex is started (codex-start.ts)', () => {
  const noNode = () => null
  const itself = (file: string) => ({ file, args: [] })
  const shim = `${NPM}\\codex.cmd`
  const start = (executable = shim, env: Record<string, string> = {}, node: () => string | null = () => ON_PATH) => codexStartOf(executable, env, node, 'win32')

  it('the package\'s entry on node, for each writer\'s launcher; pnpm\'s NODE_PATH goes in front of the session\'s', () => {
    for (const text of [npmLauncher(ENTRY), yarnLauncher(ENTRY), pnpmLauncher(ENTRY, `${NPM}\\store`)]) {
      const script = install(shim, text)
      expect(start()).toMatchObject({ file: ON_PATH, args: [script] })
    }
    expect(start().nodePath).toBe(`${NPM}\\store`)
    expect(start(shim, { Node_Path: 'C:\\mine' }).nodePath).toBe(`${NPM}\\store;C:\\mine`)
    install(shim, npmLauncher(ENTRY))
    expect(start().nodePath).toBeUndefined()
  })

  it('a launcher that is not one of them, or does not point at Codex\'s own entry, is started as it is', () => {
    const other = 'node_modules\\other\\bin\\codex.js'
    const cases: Array<[string, string]> = [
      ['another package', npmLauncher(other)],
      ['a line more', npmLauncher(ENTRY).replace('SETLOCAL\r\n', 'SETLOCAL\r\nSET EXTRA=1\r\n')],
      ['a line less', npmLauncher(ENTRY).replace('CALL :find_dp0\r\n', '')],
      ['something after the arguments', npmLauncher(ENTRY).replace('%*', '%* --more')],
      ['another target on PATH\'s branch', yarnLauncher(ENTRY).replace(/node  "%~dp0\\[^"]+"/, `node  "%~dp0\\${other}"`)],
      ['a variable in the target', npmLauncher(`%X%\\${ENTRY}`)],
      ['not a launcher', lines('@echo off', `node "%~dp0\\${ENTRY}" %*`)],
    ]
    for (const [what, text] of cases) {
      install(shim, text)
      disk.set(`${NPM}\\${other}`, '// other')
      expect(start(), what).toEqual(itself(shim))
    }
  })

  it('a half-finished or other package, no node, or a launcher too big to be one: started as it is', () => {
    for (const pkg of [{ name: 'codex', bin: { codex: 'bin/codex.js' } }, { name: '@openai/codex', bin: { codex: 'bin/other.js' } }, { name: '@openai/codex' }, null]) {
      install(shim, npmLauncher(ENTRY), ENTRY, pkg)
      expect(start(), JSON.stringify(pkg)).toEqual(itself(shim))
    }
    const script = install(shim, npmLauncher(ENTRY))
    disk.delete(script)
    expect(start()).toEqual(itself(shim))
    install(shim, npmLauncher(ENTRY))
    disk.delete(`${NPM}\\node_modules\\@openai\\codex\\package.json`)
    expect(start()).toEqual(itself(shim))
    install(shim, npmLauncher(ENTRY))
    expect(start(shim, {}, noNode)).toEqual(itself(shim))
    install(shim, npmLauncher(ENTRY) + ' '.repeat(70_000))
    expect(start()).toEqual(itself(shim))
    disk.delete(shim)
    expect(start()).toEqual(itself(shim))
  })

  it('only codex.cmd on Windows is read at all', () => {
    install(shim, npmLauncher(ENTRY))
    install(`${NPM}\\codex.bat`, npmLauncher(ENTRY))
    expect(start(`${NPM}\\codex.bat`)).toEqual(itself(`${NPM}\\codex.bat`))
    expect(start(`${NPM}\\CODEX.CMD`)).toEqual(itself(`${NPM}\\CODEX.CMD`))
    for (const platform of ['linux', 'darwin'] as const) expect(codexStartOf(shim, {}, () => ON_PATH, platform)).toEqual(itself(shim))
  })
})

describe('every way Codex is installed on Windows, every kind of start: the launch, the relay, the update', () => {
  const SID = 'abcdef0123456789abcdef60'
  /** The installed helper's copy and store: the app's folder name has spaces. */
  const RELAY = {
    helperPath: 'C:\\Users\\some one\\AppData\\Local\\AI Code Conductor\\helper\\0.1.0-0123456789ab\\aicc-helper.exe',
    store: 'C:\\Users\\some one\\AppData\\Local\\AI Code Conductor\\helper\\store',
    sid: 'ag0123456789abcdef0123456789abcd',
  }

  it.each(WAYS.flatMap((w) => KINDS.map((kind) => [w.name, kind, w] as const)))('%s, %s', (_name, kind, way) => {
    way.setup()
    const b = built(way.executable, kind, SID)
    const answer = codexHeldToolLaunch(SID, { file: b.cmd, args: b.commandLine ?? b.args, env: b.env }, RELAY, 'win32')
    if (way.script === 'cmd') {
      expect(kind === 'resume list' ? b.env.CCC_CODEX_EXECUTABLE : b.commandLine).toContain(way.executable)
      expect(answer).toEqual({ refused: 'cmd-line' })
      return
    }
    const program = way.script === null ? way.executable : way.node!
    const lead = way.script === null ? [] : [way.script]
    expect(b.commandLine).toBeUndefined()
    if (kind === 'resume list') {
      expect(b.args[0]).toBe(join(res, 'scripts', 'codex-resume-picker.js'))
      expect(b.env.CCC_CODEX_EXECUTABLE).toBe(program)
      expect(b.env.CCC_CODEX_EXECUTABLE_ARGS).toBe(way.script === null ? undefined : JSON.stringify(lead))
    } else {
      expect(b.cmd).toBe(program)
      expect(b.args.slice(0, lead.length)).toEqual(lead)
      expect(b.args.includes('resume')).toBe(kind === 'exact resume')
      expect(b.env.CCC_CODEX_EXECUTABLE_ARGS).toBeUndefined()
    }
    // What pnpm's launcher set for Codex is set as it did, and nothing for the others.
    expect(b.env.NODE_PATH).toBe(way.name === 'pnpm' ? `${PNPM}\\global\\5\\node_modules` : undefined)
    const args = (answer as { args: string[] }).args
    expect(args.some((a) => a.startsWith('mcp_servers.conductor.command='))).toBe(true)
    expect(args.some((a) => a.startsWith('mcp_servers.conductor.url='))).toBe(false)
  })

  describe('and the manager keeps it at an app update', () => {
    let dir = ''
    let helper: FakeHelper
    let manager: SessionHelperManager
    const logs: string[] = []
    const until = async (ok: () => boolean, what: string) => {
      for (let i = 0; i < 600 && !ok(); i++) await new Promise((r) => setTimeout(r, 5))
      if (!ok()) throw new Error(`timed out waiting for ${what}`)
    }
    beforeEach(async () => {
      logs.length = 0
      dir = mkdtempSync(join(tmpdir(), 'ccc-npm-kept-helper-'))
      mkdirSync(join(dir, 'install', 'helper'), { recursive: true })
      const bundled = join(dir, 'install', 'helper', 'aicc-helper.exe')
      writeFileSync(bundled, 'MZ the installed helper')
      helper = new FakeHelper()
      manager = new SessionHelperManager({
        platform: 'win32', root: join(dir, 'user', 'helper'), bundled,
        exec: async (file, args) => helper.exec(file, args),
        openStream: async (endpoint) => helper.openStream(endpoint),
        spawnDirect: () => { throw new Error('the usual start is not what this asks') },
        newTabId: () => 'newtab0123456789abcdef01', conptySource: () => null,
        log: (m) => logs.push(m), takeOver: { codex: true },
        // The helper's paths are this file's own (RELAY): the manager's are under
        // the temp folder, a Windows path only on Windows.
        tools: { codex: { serve: () => true, serving: () => true, relayLaunch: (id, launch, relay) => codexHeldToolLaunch(id, launch, { ...RELAY, sid: relay.sid }, 'win32') } },
      })
      await manager.start({ atStartup: true, plain: false, agents: true })
      await until(() => manager.serviceState().state === 'ready', 'the helper to be ready')
      setSessionHelper(manager)
    })
    afterEach(async () => {
      setSessionHelper(null)
      for (const h of helper.holders.values()) h.dropAll()
      await manager.shutdown()
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 25 })
    })

    async function held(id: string, b: ReturnType<typeof built>): Promise<FakeHolder> {
      // A Windows folder on every system: the manager is built for Windows and
      // takes no other (the temp folder is one only on Windows).
      spawnAgentPty({ sessionId: id, kind: 'codex' }, b.cmd, b.commandLine ?? b.args, { name: 'xterm-256color', cols: 120, rows: 30, cwd: `${ROOT}\\work`, env: b.env, useConpty: true })
      const sid = heldAgentSessionId(id, 'codex')
      await until(() => !!helper.holders.get(sid)?.attached, 'the session to attach')
      await until(() => logs.some((l) => l.startsWith(`[session-helper] ${id}: its Conductor tools`)), 'the tools line')
      return helper.holders.get(sid)!
    }

    it('Codex from npm: its holder launches node with the entry and the relay, no cmd.exe line, and the update counts its tab', async () => {
      const way = WAYS[0]
      way.setup()
      const h = await held(SID, built(way.executable, 'fresh', SID))
      const argv = h.launch!.argv as string[]
      expect(argv.slice(0, 2)).toEqual([way.node, way.script])
      expect(h.launch!.line).toBeUndefined()
      expect(argv.join(' ')).not.toContain('cmd.exe')
      expect(logs).toContain(`[session-helper] ${SID}: its Conductor tools go through its holder`)
      await until(() => manager.tabsKeptThroughUpdate(new Set([SID])).has(SID), 'the tab to be counted as kept')
    })

    it('a launcher the app does not read: the cmd.exe line, the loopback route, and the update ends it', async () => {
      const way = WAYS.find((w) => w.script === 'cmd')!
      way.setup()
      const h = await held(SID, built(way.executable, 'fresh', SID))
      expect(h.launch!.line).toContain(way.executable)
      expect(logs.some((l) => l.includes('stay on the loopback route'))).toBe(true)
      expect([...manager.tabsKeptThroughUpdate(new Set([SID]))]).toEqual([])
    })
  })
})
