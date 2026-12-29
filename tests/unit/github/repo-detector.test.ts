import { describe, it, expect, vi, beforeEach } from 'vitest'
import { gitThreads, gitExit, gitOk, gitFailed } from '../../helpers/git-threads'

// Git is started on the file thread, never here (GITS42, 2.1.3-beta.42, #826): the runner sends a git job to a
// set of threads this test holds, and child_process is a trap that records any start made on this thread.
const h = vi.hoisted(() => ({ started: [] as string[] }))
vi.mock('node:child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:child_process')>()
  const trap = (name: string) => (...a: unknown[]) => { h.started.push(`${name}(${String(a[0])})`); throw new Error(`${name} was called on the main thread`) }
  const patched = { ...real, spawn: trap('spawn'), spawnSync: trap('spawnSync'), execFile: trap('execFile'), execFileSync: trap('execFileSync'), exec: trap('exec'), execSync: trap('execSync') }
  return { ...patched, default: patched }
})

import { detectRepoFromCwd, defaultGitRun, GIT_RUN_PREFIX } from '../../../src/main/github/session/repo-detector'
import { isGitNotAnswered } from '../../../src/main/github/session/git-not-answered'
import { GIT_OUTPUT_MAX_BYTES, GIT_RUN_LIMIT_MS } from '../../../src/main/git-on-file-thread'
import { GIT_HARDENING } from '../../../src/main/review-diff'

/** What every run's environment carries beyond the caller's own. */
const RUN_ENV = { GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none' }
/** The switches of a run before its command: the review reader's, no signature display and no hooks. */
const switches = (noHooks: string) => [...GIT_HARDENING, '-c', 'log.showSignature=false', '-c', `core.hooksPath=${noHooks}`]

beforeEach(() => { h.started.length = 0 })

describe('detectRepoFromCwd', () => {
  it('parses git remote output', async () => {
    const run = vi.fn().mockResolvedValue('https://github.com/a/b.git\n')
    expect(await detectRepoFromCwd('/x', run)).toBe('a/b')
  })
  it('returns null on git error', async () => {
    const run = vi.fn().mockRejectedValue(new Error('no git'))
    expect(await detectRepoFromCwd('/x', run)).toBeNull()
  })
  it('returns null for non-github remote', async () => {
    const run = vi.fn().mockResolvedValue('https://gitlab.com/a/b.git\n')
    expect(await detectRepoFromCwd('/x', run)).toBeNull()
  })
  it('parses SSH remote', async () => {
    const run = vi.fn().mockResolvedValue('git@github.com:a/b.git\n')
    expect(await detectRepoFromCwd('/x', run)).toBe('a/b')
  })
})

describe('git is run by its absolute path from PATH\'s folders, on the file thread', () => {
  /** A file test over a set, with a git in every relative entry (never to be chosen). */
  const files = (...real: string[]) => {
    const set = new Set(['git.exe', '.\\git.exe', 'rel\\bin\\git.exe', 'git', './git', 'rel/git', ...real].map((p) => p.toLowerCase()))
    return (p: string) => set.has(p.toLowerCase())
  }
  const remote = () => gitThreads(() => gitOk('https://github.com/a/b.git\n'))

  it('Windows: the git.exe in PATH\'s first absolute folder that has it, in the working folder, no current-folder lookup, no pager or fsmonitor', async () => {
    const t = remote()
    const run = defaultGitRun({ platform: 'win32', env: { Path: '.;rel\\bin;%X%\\bin;C:\\Git\\cmd;D:\\Other' }, isFile: files('C:\\Git\\cmd\\git.exe', 'D:\\Other\\git.exe'), threads: () => t })
    expect(await detectRepoFromCwd('C:\\repo', run)).toBe('a/b')
    expect(t.jobs).toHaveLength(1)
    const job = t.jobs[0]
    expect(job.program).toBe('C:\\Git\\cmd\\git.exe')
    expect(job.args).toEqual([...switches('\\\\.\\nul'), 'remote', 'get-url', 'origin'])
    expect(job.file).toBe('C:\\repo')
    expect(job.env.NoDefaultCurrentDirectoryInExePath).toBe('1')
    expect(h.started).toEqual([])
  })

  it('Windows: the setting that keeps the project folder out of program lookup is one spelling, and the env passed in is left as it was', async () => {
    const t = remote()
    const env = { Path: 'C:\\Git\\cmd', NODEFAULTCURRENTDIRECTORYINEXEPATH: '' }
    const run = defaultGitRun({ platform: 'win32', env, isFile: files('C:\\Git\\cmd\\git.exe'), threads: () => t })
    await run('C:\\repo', ['status', '--porcelain'])
    expect(t.jobs[0].env).toEqual({ Path: 'C:\\Git\\cmd', NoDefaultCurrentDirectoryInExePath: '1', ...RUN_ENV })
    expect(env).toEqual({ Path: 'C:\\Git\\cmd', NODEFAULTCURRENTDIRECTORYINEXEPATH: '' })
  })

  it('macOS/Linux: the git in PATH\'s first absolute folder that has it, with the same switches', async () => {
    const t = remote()
    const run = defaultGitRun({ platform: 'linux', env: { PATH: '.:rel:/usr/local/bin:/usr/bin' }, isFile: files('/usr/bin/git'), threads: () => t })
    await run('/repo', ['status', '--porcelain'])
    expect(t.jobs[0].program).toBe('/usr/bin/git')
    expect(t.jobs[0].args).toEqual([...switches('/dev/null'), 'status', '--porcelain'])
    expect(t.jobs[0].args.slice(0, GIT_RUN_PREFIX.length)).toEqual([...GIT_RUN_PREFIX])
    expect(t.jobs[0].file).toBe('/repo')
    expect(t.jobs[0].env.NoDefaultCurrentDirectoryInExePath).toBeUndefined()
  })

  it('the environment is text only: a variable with no value is left out, as an environment of a child is', async () => {
    const t = remote()
    const run = defaultGitRun({ platform: 'linux', env: { PATH: '/usr/bin', EMPTY: '', GONE: undefined }, isFile: files('/usr/bin/git'), threads: () => t })
    await run('/repo', ['status'])
    expect(t.jobs[0].env).toEqual({ PATH: '/usr/bin', EMPTY: '', ...RUN_ENV })
  })

  it('the run has a time limit of 30 s from its start (it had none), and a bound on what git may write', async () => {
    const t = remote()
    await defaultGitRun({ platform: 'linux', env: { PATH: '/usr/bin' }, isFile: files('/usr/bin/git'), threads: () => t })('/repo', ['status'])
    expect(t.jobs[0].timeoutMs).toBe(30_000)
    expect(t.jobs[0].timeoutMs).toBe(GIT_RUN_LIMIT_MS)
    expect(t.jobs[0].maxBytes).toBe(GIT_OUTPUT_MAX_BYTES)
    expect(t.jobs[0].endBy).toBeNull()
  })

  it('no git in PATH\'s absolute folders (only in relative entries): the run rejects and nothing is sent', async () => {
    const t = remote()
    const run = defaultGitRun({ platform: 'win32', env: { PATH: '.;rel\\bin' }, isFile: files(), threads: () => t })
    await expect(run('C:\\repo', ['remote', 'get-url', 'origin'])).rejects.toThrow(/git was not found/)
    expect(await detectRepoFromCwd('C:\\repo', run)).toBeNull()
    expect(t.jobs).toEqual([])
    expect(h.started).toEqual([])
  })

  it('a git.exe in the working folder is never the git: only PATH\'s absolute folders are looked in', async () => {
    const t = remote()
    // The working folder holds a git and PATH names no folder that does: nothing is sent, and nothing is started.
    const run = defaultGitRun({ platform: 'win32', env: { PATH: 'C:\\Empty' }, isFile: (p) => p.toLowerCase() === 'c:\\repo\\git.exe', threads: () => t })
    await expect(run('C:\\repo', ['status'])).rejects.toThrow(/git was not found/)
    expect(t.jobs).toEqual([])
    expect(h.started).toEqual([])
  })

  it('a git log run shows no signatures, whatever the repository\'s own configuration says', async () => {
    const t = remote()
    const run = defaultGitRun({ platform: 'linux', env: { PATH: '/usr/bin' }, isFile: files('/usr/bin/git'), threads: () => t })
    await run('/repo', ['log', '-5', '--format=%H'])
    const args = [...t.jobs[0].args]
    const log = args.indexOf('log')
    expect(args.slice(0, log)).toEqual(expect.arrayContaining(['-c', 'log.showSignature=false']))
  })

  it('every run carries the review reader\'s switches and environment, whatever the app was started with, and no hooks', async () => {
    const env = { PATH: '/usr/bin', GIT_DIR: '/elsewhere', GIT_CONFIG_PARAMETERS: "'core.pager=x'", GIT_EXEC_PATH: '/x', HOME: '/h' }
    for (const args of [['remote', 'get-url', 'origin'], ['rev-parse', '--abbrev-ref', 'HEAD']]) {
      const t = remote()
      await defaultGitRun({ platform: 'linux', env, isFile: files('/usr/bin/git'), threads: () => t })('/repo', args)
      expect(t.jobs[0].args).toEqual([...switches('/dev/null'), ...args])
      expect(t.jobs[0].env).toEqual({ PATH: '/usr/bin', HOME: '/h', ...RUN_ENV })
    }
    const w = remote()
    await defaultGitRun({ platform: 'win32', env: { Path: 'C:\\Git\\cmd', Git_Dir: 'C:\\other' }, isFile: files('C:\\Git\\cmd\\git.exe'), threads: () => w })('C:\\repo', ['status'])
    expect(w.jobs[0].env).toEqual({ Path: 'C:\\Git\\cmd', NoDefaultCurrentDirectoryInExePath: '1', ...RUN_ENV })
  })

  it('a non-zero exit still rejects with git\'s own message, or with its exit code when it said none', async () => {
    const run = (answer: ReturnType<typeof gitExit>) => defaultGitRun({ platform: 'linux', env: { PATH: '/usr/bin' }, isFile: files('/usr/bin/git'), threads: () => gitThreads(() => answer) })
    await expect(run(gitExit(128))('/repo', ['rev-parse', 'HEAD'])).rejects.toThrow(/git exited 128/)
    await expect(run(gitExit(128, '', 'fatal: not a git repository'))('/repo', ['rev-parse', 'HEAD'])).rejects.toThrow('fatal: not a git repository')
    // A caller tells "nothing matched" (git config's exit 1) from a fault by the exit code.
    await expect(run(gitExit(1))('/repo', ['config', '--get-regexp', 'x'])).rejects.toMatchObject({ exitCode: 1 })
  })

  it('the output is decoded once, whole: a character outside ASCII is the character', async () => {
    const t = gitThreads(() => ({ ...gitOk(''), bytes: Buffer.from('?? \u00e9-\u65e5\u672c.txt\n', 'utf8') }))
    const run = defaultGitRun({ platform: 'linux', env: { PATH: '/usr/bin' }, isFile: files('/usr/bin/git'), threads: () => t })
    expect(await run('/repo', ['status', '--porcelain'])).toBe('?? \u00e9-\u65e5\u672c.txt\n')
  })
})

describe('when the file thread does not answer, git is NOT started on the main thread instead, and every caller keeps its old answer', () => {
  const env = { PATH: '/usr/bin' }
  const isFile = (p: string) => p === '/usr/bin/git'
  const runWith = (t: ReturnType<typeof gitThreads>) => defaultGitRun({ platform: 'linux', env, isFile, threads: () => t })

  // Mutation to prove this can fail: start git here (spawn) when the thread refuses. child_process is a trap.
  it('a thread that refuses the run (64 waiting, the quit, a thread that cannot start): the run rejects as git saying nothing, with no process made here', async () => {
    const t = gitThreads(() => 'refuse')
    await expect(runWith(t)('/repo', ['status'])).rejects.toSatisfy(isGitNotAnswered)
    expect(t.jobs).toHaveLength(1)
    expect(h.started).toEqual([])
  })

  it('a thread that failed with the run out, one that ended it late and one that gave up each reject as git saying nothing', async () => {
    for (const answer of [{ kind: 'error' as const, name: 'EWORKER' }, { kind: 'error' as const, name: 'ELATE' }, gitFailed('ETIMEDOUT')]) {
      await expect(runWith(gitThreads(() => answer))('/repo', ['status']), JSON.stringify(answer)).rejects.toSatisfy(isGitNotAnswered)
    }
    expect(h.started).toEqual([])
  })

  it('the rest are git itself saying something: ENOENT keeps its code, output past the bound and a bad folder do not count as not answering', async () => {
    await expect(runWith(gitThreads(() => gitFailed('ENOENT')))('/repo', ['status'])).rejects.toMatchObject({ code: 'ENOENT' })
    for (const name of ['ENOBUFS', 'EACCES', 'ESIGNAL']) {
      const err = await runWith(gitThreads(() => gitFailed(name)))('/repo', ['status']).catch((e: unknown) => e)
      expect(err, name).toBeInstanceOf(Error)
      expect(isGitNotAnswered(err), name).toBe(false)
    }
  })

  it('detectRepoFromCwd: no slug', async () => {
    expect(await detectRepoFromCwd('/repo', runWith(gitThreads(() => 'refuse')))).toBeNull()
    expect(await detectRepoFromCwd('/repo', runWith(gitThreads(() => ({ kind: 'error', name: 'EWORKER' }))))).toBeNull()
    expect(h.started).toEqual([])
  })

  it('a working folder that is no absolute path is not sent: the run rejects, and nothing is started', async () => {
    const t = gitThreads()
    await expect(runWith(t)('relative\\repo', ['status'])).rejects.toBeInstanceOf(Error)
    await expect(runWith(t)('', ['status'])).rejects.toBeInstanceOf(Error)
    expect(t.jobs).toEqual([])
    expect(h.started).toEqual([])
  })

  it('this module no longer starts a program itself: it has no child_process import', async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const src = readFileSync(resolve(__dirname, '..', '..', '..', 'src', 'main', 'github', 'session', 'repo-detector.ts'), 'utf8')
    expect(src).not.toMatch(/child_process/)
    expect(src).not.toMatch(/\b(spawn|spawnSync|execFile|execFileSync)\s*\(/)
  })
})
