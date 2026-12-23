/**
 * #879: what a user chooses for Codex lives in config.toml. A start leaves a
 * session's effort or approver off the launch line only where Codex would read
 * that very value from the files (start-files.ts, session-flags.ts), from the
 * release that warns about the key on -c (0.179.0). `codex exec` gets Codex's
 * own flag for a key from the release that has one (cli-runner.ts).
 *
 * No process is started. The disk cases make folders in the run's temp folder
 * and remove them.
 */
import { describe, it, expect, afterAll, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import fsDefault from 'node:fs'
import type { CodexOptions } from '../../../../src/shared/types'
import { flatLaunch } from '../../../helpers/flat-launch'

vi.mock('../../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => '', getDataDirectory: () => '' }))
vi.mock('../../../../src/main/conductor-mcp-server', () => ({ getConductorMcpPort: () => 0, issueMcpSessionToken: () => 'tok' }))
vi.mock('../../../../src/main/conductor-tools-switch', () => ({ readConductorToolSwitches: () => ({ master: false, switches: {} }) }))
vi.mock('../../../../src/main/config-manager', () => ({ readConfig: () => ({}), readConfigChecked: () => ({ outcome: 'absent', value: null }), getConfigDir: () => '/cfg' }))
vi.mock('../../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
/** How often a launch asked what the files say. */
const reader = vi.hoisted(() => ({ calls: 0 }))
vi.mock('../../../../src/main/providers/codex/start-files', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../src/main/providers/codex/start-files')>()
  return { ...real, codexStartFilesSay: (...args: Parameters<typeof real.codexStartFilesSay>) => { reader.calls++; return real.codexStartFilesSay(...args) } }
})

const { buildCodexSpawn: buildParts, CODEX_SPAWN_PART } = await import('../../../../src/main/providers/codex/spawn')
const build = flatLaunch(CODEX_SPAWN_PART, buildParts)
const { codexFileChoices } = await import('../../../../src/main/providers/codex/settings')
const { codexStartFilesSay } = await import('../../../../src/main/providers/codex/start-files')
const { codexLeadingFlags } = await import('../../../../src/main/providers/codex/session-flags')
const { codexCommandLine, codexReviewCommandLine } = await import('../../../../src/main/providers/codex/cli-runner')
const { codexAgentCommandLine } = await import('../../../../src/main/providers/codex/agent-run')

const made: string[] = []
function temp(): string {
  const d = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-cfgfiles-')))
  made.push(d)
  return d
}
afterAll(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }) })
function put(dir: string, name: string, text: string): void {
  const file = path.join(dir, name)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
}
/** Makes `dir` a repository as Codex takes one: a .git folder that holds HEAD. */
const repo = (dir: string): void => put(dir, '.git/HEAD', 'ref: refs/heads/main\n')
const toml = (effort?: string, reviewer?: string): string =>
  `${effort ? `model_reasoning_effort = "${effort}"\n` : ''}${reviewer ? `approvals_reviewer = "${reviewer}"\n` : ''}`

/** A home (the account's Codex folder) and a project folder that is a git repository. */
function place(account: string | null, project?: string): { home: string; cwd: string } {
  const base = temp()
  const home = path.join(base, 'home')
  const cwd = path.join(base, 'repo')
  fs.mkdirSync(home)
  repo(cwd)
  if (account !== null) put(home, 'config.toml', account)
  if (project !== undefined) put(cwd, '.codex/config.toml', project)
  return { home, cwd }
}

describe('what one config.toml says for the two keys', () => {
  it('reads the root values, whichever way they are written, and no table\'s', () => {
    expect(codexFileChoices('model = "x"\n"model_reasoning_effort" = \'high\'\napprovals_reviewer="auto_review"\n')).toEqual({ effort: 'high', reviewer: 'auto_review' })
    expect(codexFileChoices('[profiles.a]\nmodel_reasoning_effort = "high"\napprovals_reviewer = "user"\n')).toEqual({})
    expect(codexFileChoices('')).toEqual({})
  })
  it('says nothing it can be wrong about', () => {
    expect(codexFileChoices('model_reasoning_effort = ')).toBeNull()
    expect(codexFileChoices('model_reasoning_effort = 3\n')).toBeNull()
    expect(codexFileChoices('approvals_reviewer = """user"""\n')).toBeNull()
    expect(codexFileChoices('project_root_markers = ["pyproject.toml"]\nmodel_reasoning_effort = "high"\n')).toBeNull()
    expect(codexFileChoices('profile = "deep"\nmodel_reasoning_effort = "high"\n[profiles.deep]\nmodel_reasoning_effort = "low"\n')).toBeNull()
  })
})

describe('what the files a new session reads say', () => {
  it('the account\'s file, where no project file differs', () => {
    const p = place(toml('high', 'user'), toml('high'))
    expect(codexStartFilesSay(p.home, p.cwd)).toEqual({ effort: 'high', reviewer: 'user' })
  })
  it('nothing where the account\'s file is missing, or is not TOML, or is too long, or is no file', () => {
    expect(codexStartFilesSay(place(null, toml('high', 'user')).home, temp())).toEqual({})
    for (const text of ['model_reasoning_effort = ', `${toml('high')}#${'x'.repeat(1024 * 1024)}\n`]) {
      const p = place(text)
      expect(codexStartFilesSay(p.home, p.cwd)).toEqual({})
    }
    const p = place(null)
    fs.mkdirSync(path.join(p.home, 'config.toml'))
    expect(codexStartFilesSay(p.home, p.cwd)).toEqual({})
    expect(codexStartFilesSay(undefined, p.cwd)).toEqual({})
    expect(codexStartFilesSay(p.home, undefined)).toEqual({})
    expect(codexStartFilesSay('relative', p.cwd)).toEqual({})
  })
  it('a project file with another value keeps that key on the line, a project file that cannot be read keeps both', () => {
    const other = place(toml('high', 'user'), toml('low'))
    expect(codexStartFilesSay(other.home, other.cwd)).toEqual({ reviewer: 'user' })
    const reviewer = place(toml('high', 'user'), toml(undefined, 'auto_review'))
    expect(codexStartFilesSay(reviewer.home, reviewer.cwd)).toEqual({ effort: 'high' })
    const bad = place(toml('high', 'user'), 'approvals_reviewer = ')
    expect(codexStartFilesSay(bad.home, bad.cwd)).toEqual({})
    const folder = place(toml('high', 'user'))
    fs.mkdirSync(path.join(folder.cwd, '.codex', 'config.toml'), { recursive: true })
    expect(codexStartFilesSay(folder.home, folder.cwd)).toEqual({})
  })
  it('a project\'s files from the start folder up to the folder that holds .git, and none above it', () => {
    const p = place(toml('high', 'user'))
    const deep = path.join(p.cwd, 'a', 'b')
    fs.mkdirSync(deep, { recursive: true })
    put(path.dirname(p.cwd), '.codex/config.toml', toml('low', 'auto_review'))
    expect(codexStartFilesSay(p.home, deep)).toEqual({ effort: 'high', reviewer: 'user' })
    put(p.cwd, '.codex/config.toml', toml('low'))
    expect(codexStartFilesSay(p.home, deep)).toEqual({ reviewer: 'user' })
    put(path.join(p.cwd, 'a'), '.codex/config.toml', toml(undefined, 'auto_review'))
    expect(codexStartFilesSay(p.home, deep)).toEqual({})
  })
  it('a .git folder with no HEAD is not the root: the search goes on to the folder above', () => {
    const p = place(toml('high', 'user'), toml('low'))
    const inner = path.join(p.cwd, 'inner')
    fs.mkdirSync(path.join(inner, '.git'), { recursive: true })
    expect(codexStartFilesSay(p.home, inner)).toEqual({ reviewer: 'user' })
  })
  it('a .git that is a file is the root, as a worktree has it', () => {
    const p = place(toml('high', 'user'), toml('low'))
    const inner = path.join(p.cwd, 'inner')
    put(inner, '.git', 'gitdir: ../elsewhere\n')
    expect(codexStartFilesSay(p.home, inner)).toEqual({ effort: 'high', reviewer: 'user' })
  })
  it('a .git that cannot be looked at is passed by, as Codex passes it by', () => {
    const p = place(toml('high', 'user'), toml('low'))
    const inner = path.join(p.cwd, 'inner')
    repo(inner)
    const real = fsDefault.statSync
    const spy = vi.spyOn(fsDefault, 'statSync').mockImplementation(((file: fs.PathLike, ...rest: unknown[]) => {
      if (String(file) === path.join(inner, '.git')) throw Object.assign(new Error('EACCES'), { code: 'EACCES' })
      return (real as (...a: unknown[]) => unknown)(file, ...rest)
    }) as typeof fsDefault.statSync)
    try {
      expect(codexStartFilesSay(p.home, inner)).toEqual({ reviewer: 'user' })
    } finally {
      spy.mockRestore()
    }
  })
  it('in no repository the start folder\'s file alone', () => {
    const base = temp()
    const home = path.join(base, 'home')
    const cwd = path.join(base, 'outer', 'work')
    fs.mkdirSync(cwd, { recursive: true })
    put(home, 'config.toml', toml('high'))
    put(path.join(base, 'outer'), '.codex/config.toml', toml('low'))
    expect(codexStartFilesSay(home, cwd)).toEqual({ effort: 'high' })
  })
  it('a folder on a network share is not looked at: nothing is read and both keys stay', () => {
    const p = place(toml('high', 'user'))
    const seen: string[] = []
    // A share is never asked here, whatever the code does: the call is noted and answered as not there.
    const note = <T extends (...a: never[]) => unknown>(real: T) => ((file: unknown, ...rest: unknown[]) => {
      seen.push(String(file))
      if (/^[\\/]{2}/.test(String(file))) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
      return (real as unknown as (...a: unknown[]) => unknown)(file, ...rest)
    }) as unknown as T
    // The real calls, taken before any is replaced.
    const real = { stat: fsDefault.statSync, read: fsDefault.readFileSync, path: fsDefault.realpathSync.native }
    const spies = [
      vi.spyOn(fsDefault, 'statSync').mockImplementation(note(real.stat)),
      vi.spyOn(fsDefault, 'readFileSync').mockImplementation(note(real.read)),
      vi.spyOn(fsDefault.realpathSync, 'native').mockImplementation(note(real.path)),
    ]
    try {
      expect(codexStartFilesSay(p.home, '//server/share/project')).toEqual({})
      expect(codexStartFilesSay('//server/share/home', p.cwd)).toEqual({})
      expect(seen).toEqual([])
    } finally {
      for (const spy of spies) spy.mockRestore()
    }
  })
  it('a folder that resolves to a network share keeps both keys, and the share is not looked into', () => {
    const p = place(toml('high', 'user'))
    const seen: string[] = []
    const real = { stat: fsDefault.statSync, path: fsDefault.realpathSync.native }
    const spies = [
      vi.spyOn(fsDefault.realpathSync, 'native').mockImplementation(((file: fs.PathLike) => (String(file) === p.cwd ? '\\\\server\\share\\repo' : real.path(file))) as typeof fsDefault.realpathSync.native),
      vi.spyOn(fsDefault, 'statSync').mockImplementation(((file: fs.PathLike, ...rest: unknown[]) => {
        if (/^[\\/]{2}/.test(String(file))) { seen.push(String(file)); throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }) }
        return (real.stat as (...a: unknown[]) => unknown)(file, ...rest)
      }) as typeof fsDefault.statSync),
    ]
    try {
      expect(codexStartFilesSay(p.home, p.cwd)).toEqual({})
      expect(seen).toEqual([])
    } finally {
      for (const spy of spies) spy.mockRestore()
    }
  })
  // A mapped drive letter or a junction whose server is gone: each call on it can wait for the share to time out.
  it('a start folder that cannot be resolved keeps both keys, and nothing under it is looked at', () => {
    const p = place(toml('high', 'user'))
    const seen: string[] = []
    const real = { stat: fsDefault.statSync, path: fsDefault.realpathSync.native }
    const spies = [
      vi.spyOn(fsDefault.realpathSync, 'native').mockImplementation(((file: fs.PathLike) => {
        if (String(file) === p.cwd) throw Object.assign(new Error('UNKNOWN'), { code: 'UNKNOWN' })
        return real.path(file)
      }) as typeof fsDefault.realpathSync.native),
      vi.spyOn(fsDefault, 'statSync').mockImplementation(((file: fs.PathLike, ...rest: unknown[]) => {
        if (String(file).startsWith(p.cwd)) seen.push(String(file))
        return (real.stat as (...a: unknown[]) => unknown)(file, ...rest)
      }) as typeof fsDefault.statSync),
    ]
    try {
      expect(codexStartFilesSay(p.home, p.cwd)).toEqual({})
      expect(seen).toEqual([])
    } finally {
      for (const spy of spies) spy.mockRestore()
    }
  })
  it('walks the parents once where the folder resolves to itself', () => {
    const p = place(toml('high', 'user'))
    const stat = vi.spyOn(fsDefault, 'statSync')
    try {
      expect(codexStartFilesSay(p.home, p.cwd)).toEqual({ effort: 'high', reviewer: 'user' })
      expect(stat.mock.calls.filter(([file]) => String(file) === path.join(p.cwd, '.git'))).toHaveLength(1)
    } finally {
      stat.mockRestore()
    }
  })
  it('where the account\'s file gives neither key, no project folder is looked at', () => {
    const p = place('model = "gpt-5.5"\n', toml('low'))
    const deep = path.join(p.cwd, 'a', 'b', 'c')
    fs.mkdirSync(deep, { recursive: true })
    const stat = vi.spyOn(fsDefault, 'statSync')
    try {
      expect(codexStartFilesSay(p.home, deep)).toEqual({})
      expect(stat.mock.calls.map(([file]) => String(file))).toEqual([path.join(p.home, 'config.toml')])
    } finally {
      stat.mockRestore()
    }
  })
  it('the account\'s own folder is not read as a project\'s', () => {
    const base = temp()
    const cwd = path.join(base, 'repo')
    repo(cwd)
    const home = path.join(cwd, '.codex')
    put(home, 'config.toml', toml('high'))
    expect(codexStartFilesSay(home, cwd)).toEqual({ effort: 'high' })
  })
})

const values = (args: readonly string[]): string[] => args.filter((a, i) => args[i - 1] === '-c' && /^(model_reasoning_effort|approvals_reviewer)=/.test(a))
const lead = (co: Partial<CodexOptions>, files?: Parameters<typeof codexLeadingFlags>[2]) => values(codexLeadingFlags({ permissionsPreset: 'default', ...co }, null, files))

describe('which keys the line leaves out', () => {
  it('the effort, where the files say it; a resumed conversation only where the launch names a model', () => {
    expect(lead({ reasoningEffort: 'high' })).toEqual(['model_reasoning_effort=high'])
    expect(lead({ reasoningEffort: 'high' }, { effort: 'high' })).toEqual([])
    expect(lead({ reasoningEffort: 'high' }, { effort: 'low' })).toEqual(['model_reasoning_effort=high'])
    expect(lead({ reasoningEffort: 'high' }, { effort: 'high', resumed: true })).toEqual(['model_reasoning_effort=high'])
    expect(lead({ reasoningEffort: 'high', model: 'gpt-5.5' }, { effort: 'high', resumed: true })).toEqual([])
  })
  it('the approver never where Codex asks the user, whatever the files say', () => {
    for (const preset of ['read-only', 'standard', 'plan'] as const) {
      expect(lead({ permissionsPreset: preset }, { reviewer: 'user' }), preset).toEqual(['approvals_reviewer=user'])
    }
  })
  it('the approver where Codex\'s own reviewer answers, on a new conversation only', () => {
    expect(lead({ permissionsPreset: 'approve-for-me' }, { reviewer: 'auto_review' })).toEqual([])
    expect(lead({ permissionsPreset: 'approve-for-me' }, { reviewer: 'auto_review', resumed: true })).toEqual(['approvals_reviewer=auto_review'])
    expect(lead({ permissionsPreset: 'approve-for-me' }, { reviewer: 'user' })).toEqual(['approvals_reviewer=auto_review'])
    expect(lead({ permissionsPreset: 'approve-for-me' }, {})).toEqual(['approvals_reviewer=auto_review'])
  })
  it('the approver where nothing is asked at all, resumed too', () => {
    for (const preset of ['auto', 'unrestricted'] as const) {
      expect(lead({ permissionsPreset: preset }, { reviewer: 'user' }), preset).toEqual([])
      expect(lead({ permissionsPreset: preset }, { reviewer: 'user', resumed: true }), preset).toEqual([])
      expect(lead({ permissionsPreset: preset }, { reviewer: 'auto_review' }), preset).toEqual(['approvals_reviewer=user'])
    }
  })
  it('Default gives no approver with or without files', () => {
    expect(lead({}, { reviewer: 'user' })).toEqual([])
    expect(lead({})).toEqual([])
  })
})

describe('the builder, every route of a launch here', () => {
  const ID = '019dd000-0001-7000-8000-0000000000c9'
  const options = { model: 'gpt-5.5', reasoningEffort: 'high', permissionsPreset: 'approve-for-me' } as const
  function launch(version: string | null, over: Record<string, unknown> = {}, codexOptions: Partial<CodexOptions> = options) {
    const p = place(toml('high', 'auto_review'))
    const sessionsDir = path.join(p.home, 'sessions')
    put(path.join(sessionsDir, '2026', '12', '23'), `rollout-2026-12-23T10-00-00-${ID}.jsonl`,
      `${JSON.stringify({ timestamp: new Date().toISOString(), type: 'session_meta', payload: { id: ID, cwd: p.cwd, cli_version: '0.180.0' } })}\n`)
    const realmLaunch = { executable: process.platform === 'win32' ? 'C:\\ci\\codex.exe' : '/opt/codex/codex', env: { PATH: '/usr/bin', CODEX_HOME: p.home }, sessionsDir }
    const extra = 'resume' in over ? { resume: { uuid: ID, cwd: p.cwd } } : over
    return build({ sessionId: 'abcdef0123456789abcdef60', realmLaunch, cwd: p.cwd, codexOptions, ...(version ? { codexSandbox: { windows: false, version } } : {}), ...extra })
  }

  it('a new conversation leaves out what the account\'s file says, from 0.179.0', () => {
    expect(values(launch('0.180.0').args)).toEqual([])
    expect(values(launch('0.179.0').args)).toEqual([])
  })
  it('an older Codex, or one whose version is not known, keeps the line it had', () => {
    const both = ['model_reasoning_effort=high', 'approvals_reviewer=auto_review']
    expect(values(launch('0.178.0').args)).toEqual(both)
    expect(values(launch(null).args)).toEqual(both)
  })
  it('no file is read where no key could be left off', () => {
    const read = (codexOptions: Partial<CodexOptions>, over: Record<string, unknown> = {}): number => {
      reader.calls = 0
      launch('0.180.0', over, codexOptions)
      return reader.calls
    }
    for (const permissionsPreset of ['default', 'standard', 'read-only', 'plan'] as const) {
      expect(read({ permissionsPreset }), permissionsPreset).toBe(0)
      expect(read({ permissionsPreset, reasoningEffort: 'high' }), `${permissionsPreset} with an effort`).toBe(1)
      // A resumed conversation keeps its own effort where no model is named.
      expect(read({ permissionsPreset, reasoningEffort: 'high' }, { resume: true }), `${permissionsPreset} resumed`).toBe(0)
    }
    for (const permissionsPreset of ['approve-for-me', 'auto', 'unrestricted'] as const) {
      expect(read({ permissionsPreset }), permissionsPreset).toBe(1)
    }
    // Resumed, only a choice that never asks can have its key left off.
    expect(read({ permissionsPreset: 'approve-for-me' }, { resume: true })).toBe(0)
    expect(read({ permissionsPreset: 'auto' }, { resume: true })).toBe(1)
  })
  it('the resume list keeps both keys', () => {
    expect(values(launch('0.180.0', { useResumePicker: true }).args)).toEqual(['model_reasoning_effort=high', 'approvals_reviewer=auto_review'])
  })
  it('an exact resume keeps the approver, and the effort too where no model is named', () => {
    const named = launch('0.180.0', { resume: true })
    expect(named.resumeId).toBe(ID)
    expect(values(named.args)).toEqual(['approvals_reviewer=auto_review'])
    const bare = launch('0.180.0', { resume: true }, { reasoningEffort: 'high', permissionsPreset: 'approve-for-me' })
    expect(values(bare.args)).toEqual(['model_reasoning_effort=high', 'approvals_reviewer=auto_review'])
  })
})

describe('a conversation resumed in a folder of its own', () => {
  const ID = '019dd000-0001-7000-8000-0000000000ca'
  it('takes the project files of the folder it resumes in, not of the tab\'s', () => {
    const p = place(toml('high'))
    const theirs = path.join(path.dirname(p.cwd), 'elsewhere')
    repo(theirs)
    put(theirs, '.codex/config.toml', toml('low'))
    const sessionsDir = path.join(p.home, 'sessions')
    put(path.join(sessionsDir, '2026', '12', '23'), `rollout-2026-12-23T10-00-00-${ID}.jsonl`,
      `${JSON.stringify({ timestamp: new Date().toISOString(), type: 'session_meta', payload: { id: ID, cwd: theirs, cli_version: '0.180.0' } })}\n`)
    const realmLaunch = { executable: process.platform === 'win32' ? 'C:\\ci\\codex.exe' : '/opt/codex/codex', env: { PATH: '/usr/bin', CODEX_HOME: p.home }, sessionsDir }
    const got = build({ sessionId: 'abcdef0123456789abcdef61', realmLaunch, cwd: p.cwd, codexOptions: { model: 'gpt-5.5', reasoningEffort: 'high', permissionsPreset: 'default' }, codexSandbox: { windows: false, version: '0.180.0' }, resume: { uuid: ID, cwd: theirs } })
    expect(got.resumeId).toBe(ID)
    expect(got.cwd, 'the CLI starts where the conversation ran').toBe(theirs)
    expect(values(got.args)).toEqual(['model_reasoning_effort=high'])
  })
})

describe('codex exec takes Codex\'s own flags from the release that has them', () => {
  const exe = process.platform === 'win32' ? 'C:\\ci\\codex.exe' : '/opt/codex/codex'
  const env = process.platform === 'win32' ? { SystemRoot: 'C:\\Windows' } : {}
  const words = (cmd: ReturnType<typeof codexCommandLine>): string[] => {
    if ('refused' in cmd) throw new Error(cmd.refused)
    return cmd.args
  }
  const set = (args: readonly string[]): string[] => args.filter((_, i) => args[i - 1] === '-c').map((v) => v.split('=')[0])

  it.each(['analysis', 'insights'] as const)('the %s run', (operation) => {
    const at = (version: string | null) => words(codexCommandLine(exe, operation, process.platform, env, version))
    for (const version of [null, '0.178.0']) {
      expect(set(at(version))).toContain('web_search')
      expect(set(at(version))).toContain('agents.enabled')
      expect(at(version)).not.toContain('--no-subagents')
    }
    expect(at('0.179.0')).toContain('--no-subagents')
    expect(set(at('0.179.0'))).not.toContain('agents.enabled')
    expect(set(at('0.179.0'))).toContain('web_search')
    const newest = at('0.180.0')
    expect(newest.slice(newest.indexOf('--web-search'), newest.indexOf('--web-search') + 2)).toEqual(['--web-search', 'disabled'])
    expect(set(newest)).not.toContain('web_search')
    expect(set(newest)).toEqual(expect.arrayContaining(['project_doc_max_bytes', 'project_root_markers']))
    expect(newest.at(-1)).toBe('-')
  })
  it('a review and an agent run give the effort by flag from 0.180.0', () => {
    const review = (version: string) => words(codexReviewCommandLine(exe, { effort: 'high' }, process.platform, env, version))
    expect(set(review('0.179.0'))).toContain('model_reasoning_effort')
    expect(review('0.180.0').join(' ')).toContain('--effort high')
    expect(set(review('0.180.0'))).not.toContain('model_reasoning_effort')
    const agent = (version: string | null) => words(codexAgentCommandLine(exe, { effort: 'low', sandbox: 'read-only', version }, process.platform, env))
    expect(set(agent('0.179.0'))).toContain('model_reasoning_effort')
    expect(agent('0.180.0').join(' ')).toContain('--effort low')
    expect(set(agent('0.180.0'))).toEqual([])
  })
})
