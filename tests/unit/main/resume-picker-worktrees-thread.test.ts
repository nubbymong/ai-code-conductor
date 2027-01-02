/**
 * The resume picker's list of worktrees is read by git on the file thread, never on the main thread (GITS42
 * pull request 1, 2.1.3-beta.42, #826).
 *
 * pickerCandidateDirs ran `git worktree list --porcelain` with execFile before a managed launch (a session's
 * launch waits for the answer), and the process is made on the thread that calls it: one start of git.exe held
 * the window 14.1 s and 22.5 s on beta.41. It now sends the same run to the file thread's git lane. What is NOT
 * changed: git's own arguments (the picker's), the environment the launch carries (on Windows with
 * NoDefaultCurrentDirectoryInExePath=1 in one spelling), the full path of git the picker's rule finds, the list
 * and its order, and the 5 s: those 5 s are for the WHOLE wait, queue behind other gits included, because the
 * launch waits for it. A thread that refuses, fails or does not answer is no list (the picker then works in the
 * configured folder, which is gated), and git is never started here instead.
 *
 * The thread is a stand-in the test holds; child_process is a trap. No process is started.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as os from 'node:os'
import * as path from 'node:path'
import { gitThreads, gitOk, gitExit, gitFailed, type GitReply } from '../../helpers/git-threads'

const h = vi.hoisted(() => ({ started: [] as string[] }))
vi.mock('child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('child_process')>()
  const trap = (name: string) => (...a: unknown[]) => { h.started.push(`${name}(${String(a[0])})`); throw new Error(`${name} was called on the main thread`) }
  const patched = { ...real, spawn: trap('spawn'), spawnSync: trap('spawnSync'), execFile: trap('execFile'), execFileSync: trap('execFileSync'), exec: trap('exec'), execSync: trap('execSync') }
  return { ...patched, default: patched }
})

import { pickerCandidateDirs, _setPickerGitLookupForTest } from '../../../src/main/resume-picker-worktrees'

const GIT = path.resolve(os.tmpdir(), 'ccc-picker-thread-stand-in', process.platform === 'win32' ? 'git.exe' : 'git')
const CWD = path.resolve(os.tmpdir(), 'ccc-picker-thread-repo')
const porcelain = (...dirs: string[]): string => dirs.map((d) => `worktree ${d}\nHEAD 0000000000000000000000000000000000000000\nbranch refs/heads/x\n`).join('\n')

beforeEach(() => { _setPickerGitLookupForTest(async () => GIT) })
afterEach(() => { _setPickerGitLookupForTest(null); vi.useRealTimers(); h.started.length = 0 })

const list = (reply: (n: number) => GitReply, env: NodeJS.ProcessEnv = { PATH: '/bin', Odd: 'x' }) => {
  const t = gitThreads((_job, n) => reply(n))
  return { t, done: pickerCandidateDirs(CWD, env, () => t) }
}

describe('what is sent: the picker\'s own run, unchanged', () => {
  it('git by the full path the picker\'s rule found, the picker\'s arguments, in the launch\'s folder, under the launch\'s environment', async () => {
    const { t, done } = list(() => gitOk(porcelain(path.resolve('/a/main'), path.resolve('/a/wt'))))
    const dirs = await done
    expect(t.jobs).toHaveLength(1)
    const job = t.jobs[0]
    expect(job.program).toBe(GIT)
    expect(job.args).toEqual(['--no-pager', '-c', 'core.fsmonitor=false', 'worktree', 'list', '--porcelain'])
    expect(job.file).toBe(CWD)
    expect(job.env.PATH).toBe('/bin')
    expect(job.env.Odd).toBe('x')
    if (os.platform() === 'win32') {
      expect(Object.keys(job.env).filter((k) => k.toUpperCase() === 'NODEFAULTCURRENTDIRECTORYINEXEPATH')).toEqual(['NoDefaultCurrentDirectoryInExePath'])
      expect(job.env.NoDefaultCurrentDirectoryInExePath).toBe('1')
    } else {
      expect(job.env.NoDefaultCurrentDirectoryInExePath).toBeUndefined()
    }
    expect(dirs).toEqual([path.resolve('/a/main'), path.resolve('/a/wt')])
    expect(h.started).toEqual([])
  })

  it('an Ask launch\'s git ceiling travels in the environment, and the launch\'s own environment object is left as it was', async () => {
    const env: NodeJS.ProcessEnv = { PATH: '/bin', GIT_CEILING_DIRECTORIES: '/res', NODEFAULTCURRENTDIRECTORYINEXEPATH: '' }
    const { t, done } = list(() => gitOk(''), env)
    await done
    expect(t.jobs[0].env.GIT_CEILING_DIRECTORIES).toBe('/res')
    expect(env).toEqual({ PATH: '/bin', GIT_CEILING_DIRECTORIES: '/res', NODEFAULTCURRENTDIRECTORYINEXEPATH: '' })
  })

  it('the run has the picker\'s 5 s as the WHOLE wait: it may not start after it, and is not left running past it; 1 MiB of output at most', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(20_000_000)
    const { t, done } = list(() => 'hold')
    await vi.advanceTimersByTimeAsync(0)
    const job = t.jobs[0]
    expect(job.timeoutMs).toBe(5000)
    expect(job.notAfter).toBe(20_005_000)
    expect(job.endBy).toBe(20_005_000)
    expect(job.maxBytes).toBe(1 << 20)
    let result: unknown = 'pending'
    void done.then((v) => { result = v })
    await vi.advanceTimersByTimeAsync(4999)
    expect(result).toBe('pending')
    await vi.advanceTimersByTimeAsync(1)
    expect(result).toEqual([]) // no list: the launch goes on in its configured folder
  })
})

describe('what comes back: the list the picker reads, or none', () => {
  it('lists every worktree in the order git lists them, each as an absolute path', async () => {
    const dirs = [path.resolve('/r/main'), path.resolve('/r/wt-b'), path.resolve('/r/wt-a')]
    const { done } = list(() => gitOk(porcelain(...dirs)))
    expect(await done).toEqual(dirs)
  })

  it('no git found: no list, and nothing is sent', async () => {
    _setPickerGitLookupForTest(async () => null)
    const { t, done } = list(() => gitOk('x'))
    expect(await done).toEqual([])
    expect(t.jobs).toEqual([])
  })

  it('a git that fails (an exit that is not 0), says nothing, or writes past its bound is no list', async () => {
    for (const answer of [gitExit(128, '', 'fatal: not a git repository'), gitOk(''), gitFailed('ENOBUFS'), gitFailed('ENOENT'), gitFailed('ETIMEDOUT')]) {
      const { done } = list(() => answer)
      expect(await done, JSON.stringify(answer.kind)).toEqual([])
    }
    expect(h.started).toEqual([])
  })

  // Mutation to prove this can fail: start git with execFile again when the thread refuses (child_process is a trap).
  it('a thread that refuses, fails or does not answer is no list, and git is NOT started here instead', async () => {
    expect(await list(() => 'refuse').done).toEqual([])
    expect(await list(() => ({ kind: 'error', name: 'EWORKER' })).done).toEqual([])
    expect(await list(() => ({ kind: 'error', name: 'ELATE' })).done).toEqual([])
    expect(h.started).toEqual([])
  })

  it('a lookup of git that fails is no list either', async () => {
    _setPickerGitLookupForTest(async () => { throw new Error('the lookup failed') })
    const { t, done } = list(() => gitOk('x'))
    expect(await done).toEqual([])
    expect(t.jobs).toEqual([])
  })

  it('this module starts no program itself: it has no child_process import', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'main', 'resume-picker-worktrees.ts'), 'utf8')
    expect(src).not.toMatch(/child_process/)
    expect(src).not.toMatch(/\b(execFile|execFileSync|spawn|spawnSync)\s*\(/)
  })
})
