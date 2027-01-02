/**
 * The current branch is read from the repository's HEAD file by the file thread, not by starting git
 * (FRZ40 pull request 2, 2.1.3-beta.40).
 *
 * Why: getBranch (each GitHub sync of each session) and readCurrentBranch (each registration) started
 * `git rev-parse --abbrev-ref HEAD`, a program start on every call, to learn one line of a small file.
 *
 * What is held here (github/session/branch-from-head.ts):
 *  - `.git/HEAD`, or the folder a `.git` FILE names (a worktree, a submodule), is read by a read job
 *    of the file thread (opened, read and closed in one job: no handle is held between turns);
 *  - `ref: refs/heads/<name>` is the branch, a bare hash is a detached HEAD (no branch), and anything
 *    else the FILE cannot say starts git as before: `refs/heads/.invalid` (what git writes for a
 *    reftable repository), no .git, a HEAD over 4 KB, a HEAD with a control character, a name git
 *    would refuse, a file this app may not read;
 *  - a thread that does not take the job, answers an I/O error or does not answer in 10 s is NOT the
 *    file saying anything: that is a drive (or a thread) that did not answer, and starting git with its
 *    working folder on that drive, from the sync's timer, is the very thing the lane exists to end
 *    (git's start held the window 37.3 s on 13 Dec 2026). So nothing is started: the branch is unknown,
 *    branchOf throws as git's own failure does, and both handlers keep their old answers;
 *  - the answer for git's output is the old one: the name, no name for HEAD, git's failure thrown;
 *  - on Windows 200 reads beside a loop that switches the branch the way git does (a lock file
 *    renamed over HEAD) never make a switch fail.
 *
 * Real files in a temp folder of the test's own; the thread is the in-process reader of
 * tests/unit/setup.ts (the worker's own job function), or a stand-in that is refused or never answers.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, renameSync, readFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { branchFromHead, branchOf } from '../../../src/main/github/session/branch-from-head'
import type { FileThreads } from '../../../src/main/file-thread'
import { defaultGitRun, type RunGit } from '../../../src/main/github/session/repo-detector'
import { isGitNotAnswered } from '../../../src/main/github/session/git-not-answered'

let root = ''
const mk = (rel: string): string => { const d = join(root, rel); mkdirSync(d, { recursive: true }); return d }
const head = (repo: string, text: string): void => { mk(join(repo, '.git')); writeFileSync(join(root, repo, '.git', 'HEAD'), text) }
const SHA = 'a'.repeat(40)

beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'branch-head-')) })
afterEach(() => { vi.useRealTimers(); rmSync(root, { recursive: true, force: true }) })

describe('the branch is in HEAD', () => {
  it('a branch', async () => {
    head('r', 'ref: refs/heads/main\n')
    expect(await branchFromHead(join(root, 'r'))).toEqual({ kind: 'branch', name: 'main' })
  })

  it('a branch with slashes, dots, dashes and a name that is not ASCII, with or without the final newline', async () => {
    for (const name of ['feature/a-b/c', 'release/v2.1.3', 'fix_12/ünï', 'topic/日本語', 'a@b', 'x+y']) {
      head('r', `ref: refs/heads/${name}`)
      expect(await branchFromHead(join(root, 'r'))).toEqual({ kind: 'branch', name })
      head('r', `ref: refs/heads/${name}\n`)
      expect(await branchFromHead(join(root, 'r'))).toEqual({ kind: 'branch', name })
    }
  })

  it('a worktree: the .git FILE names the folder, relative to the working folder or absolute', async () => {
    head('main', 'ref: refs/heads/trunk\n')
    const wt = mk('main/.git/worktrees/wt')
    writeFileSync(join(wt, 'HEAD'), 'ref: refs/heads/feature/wt\n')
    mk('wt1')
    writeFileSync(join(root, 'wt1', '.git'), 'gitdir: ../main/.git/worktrees/wt\n')
    expect(await branchFromHead(join(root, 'wt1'))).toEqual({ kind: 'branch', name: 'feature/wt' })
    mk('wt2')
    writeFileSync(join(root, 'wt2', '.git'), `gitdir: ${wt}\n`)
    expect(await branchFromHead(join(root, 'wt2'))).toEqual({ kind: 'branch', name: 'feature/wt' })
  })

  it('a worktree whose .git file is not a single gitdir line starts git', async () => {
    mk('w')
    for (const text of ['', 'gitdir:\n', 'gitdir: \n', 'not a pointer\n', 'gitdir: a\nmore\n', `gitdir: ../x\u0007y\n`, 'gitdir: ' + 'x'.repeat(5000)]) {
      writeFileSync(join(root, 'w', '.git'), text)
      expect(await branchFromHead(join(root, 'w')), JSON.stringify(text.slice(0, 20))).toEqual({ kind: 'ask-git' })
    }
  })

  it('a detached HEAD (a bare hash, SHA-1 or SHA-256) is no branch', async () => {
    head('r', `${SHA}\n`)
    expect(await branchFromHead(join(root, 'r'))).toEqual({ kind: 'detached' })
    head('r', `${'b'.repeat(64)}\n`)
    expect(await branchFromHead(join(root, 'r'))).toEqual({ kind: 'detached' })
  })
})

describe('anything else starts git, as before', () => {
  it('refs/heads/.invalid (a reftable repository), and names git would refuse or that name something other than a branch', async () => {
    const asks = [
      'ref: refs/heads/.invalid\n',
      'ref: refs/heads/.hidden\n',
      'ref: refs/heads/a/.b\n',
      'ref: refs/heads/\n',
      'ref: refs/heads\n',
      'ref: refs/heads/a..b\n',
      'ref: refs/heads/a b\n',
      'ref: refs/heads/a~1\n',
      'ref: refs/heads/a^\n',
      'ref: refs/heads/a:b\n',
      'ref: refs/heads/a?\n',
      'ref: refs/heads/a*\n',
      'ref: refs/heads/a[\n',
      'ref: refs/heads/a\\b\n',
      'ref: refs/heads/a@{1}\n',
      'ref: refs/heads/-x\n',
      'ref: refs/heads/a/\n',
      'ref: refs/heads/a//b\n',
      'ref: refs/heads/a.\n',
      'ref: refs/heads/a.lock\n',
      'ref: refs/remotes/origin/main\n',
      'ref: refs/tags/v1\n',
      'ref: HEAD\n',
      'refs/heads/main\n',
      'ref:refs/heads/main\n',
      'ref: refs/heads/main\nref: refs/heads/other\n',
      '',
      '\n',
      'garbage',
      `${'a'.repeat(39)}\n`,
      `${'a'.repeat(41)}\n`,
      `${'g'.repeat(40)}\n`,
    ]
    for (const text of asks) {
      head('r', text)
      expect(await branchFromHead(join(root, 'r')), JSON.stringify(text)).toEqual({ kind: 'ask-git' })
    }
  })

  it('no .git at all (a plain folder, or a folder inside a repository), a .git with no HEAD, a folder that is gone', async () => {
    mk('plain')
    expect(await branchFromHead(join(root, 'plain'))).toEqual({ kind: 'ask-git' })
    head('r', 'ref: refs/heads/main\n')
    mk('r/sub')
    expect(await branchFromHead(join(root, 'r', 'sub'))).toEqual({ kind: 'ask-git' })
    mk('nohead/.git')
    expect(await branchFromHead(join(root, 'nohead'))).toEqual({ kind: 'ask-git' })
    expect(await branchFromHead(join(root, 'gone'))).toEqual({ kind: 'ask-git' })
  })

  it('a HEAD over 4 KB, and a HEAD with a control character in it', async () => {
    head('r', `ref: refs/heads/${'x'.repeat(5000)}\n`)
    expect(await branchFromHead(join(root, 'r'))).toEqual({ kind: 'ask-git' })
    for (const bad of ['\u0007', '\u0000', '\r', '\t', '\u001b', '\u007f']) {
      head('r', `ref: refs/heads/a${bad}b\n`)
      expect(await branchFromHead(join(root, 'r')), JSON.stringify(bad)).toEqual({ kind: 'ask-git' })
    }
    head('r', 'ref: refs/heads/main\r\n')
    expect(await branchFromHead(join(root, 'r'))).toEqual({ kind: 'ask-git' })
  })

  it('a thread that does not take the job, one that answers an I/O error, and one that never answers (after ten seconds) leave the branch UNKNOWN: git is not asked', async () => {
    head('r', 'ref: refs/heads/main\n')
    const refusing: FileThreads = { submit: () => false, shutdown: () => {} }
    expect(await branchFromHead(join(root, 'r'), refusing)).toEqual({ kind: 'unknown' })
    for (const name of ['EIO', 'EWORKER', 'ETIMEDOUT', 'EBUSY', 'UNKNOWN', 'ENETDOWN']) {
      const failing: FileThreads = { submit: (_job, done) => { done({ kind: 'error', name }); return true }, shutdown: () => {} }
      expect(await branchFromHead(join(root, 'r'), failing), name).toEqual({ kind: 'unknown' })
    }
    vi.useFakeTimers()
    const silent: FileThreads = { submit: () => true, shutdown: () => {} }
    const pending = branchFromHead(join(root, 'r'), silent)
    await vi.advanceTimersByTimeAsync(9_999)
    let settled = false
    void pending.then(() => { settled = true })
    await Promise.resolve()
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await pending).toEqual({ kind: 'unknown' })
  })

  it('a worktree whose pointer or whose HEAD cannot be read because the drive did not answer is unknown too, not git', async () => {
    mk('w')
    // The first read says there is no .git/HEAD (answered); the next ones are the stalled ones.
    const answers: Array<(file: string) => { kind: 'error'; name: string } | { kind: 'text'; identity: string; size: number; bytes: Buffer }> = [
      () => ({ kind: 'error', name: 'ENOTDIR' }),
      () => ({ kind: 'error', name: 'EIO' }),
    ]
    let i = 0
    const stalls: FileThreads = { submit: (_job, done) => { done(answers[i++ % answers.length]('')); return true }, shutdown: () => {} }
    expect(await branchFromHead(join(root, 'w'), stalls)).toEqual({ kind: 'unknown' })
    const pointerThenStall: Array<{ kind: 'error'; name: string } | { kind: 'text'; identity: string; size: number; bytes: Buffer }> = [
      { kind: 'error', name: 'ENOTDIR' },
      { kind: 'text', identity: '1:1', size: 20, bytes: Buffer.from('gitdir: ../x/.git/worktrees/w\n') },
      { kind: 'error', name: 'ETIMEDOUT' },
    ]
    let j = 0
    const second: FileThreads = { submit: (_job, done) => { done(pointerThenStall[j++]); return true }, shutdown: () => {} }
    expect(await branchFromHead(join(root, 'w'), second)).toEqual({ kind: 'unknown' })
  })

  it('a file this app may not read is the file saying so: git is asked, as before', async () => {
    head('r', 'ref: refs/heads/main\n')
    for (const name of ['EACCES', 'EPERM', 'ELOOP', 'EISDIR', 'EINVAL', 'ENAMETOOLONG']) {
      const denying: FileThreads = { submit: (_job, done) => { done({ kind: 'error', name }); return true }, shutdown: () => {} }
      expect(await branchFromHead(join(root, 'r'), denying), name).toEqual({ kind: 'ask-git' })
    }
  })

  it('the job is a read of at most 4 KB of a file named HEAD (or .git), never a longer span', async () => {
    head('r', 'ref: refs/heads/main\n')
    const seen: Array<Record<string, unknown>> = []
    const spy: FileThreads = { submit: (job, done) => { seen.push(job as unknown as Record<string, unknown>); done({ kind: 'text', identity: '1:1', size: 3, bytes: Buffer.from('ref: refs/heads/z\n') }); return true }, shutdown: () => {} }
    expect(await branchFromHead(join(root, 'r'), spy)).toEqual({ kind: 'branch', name: 'z' })
    expect(seen).toHaveLength(1)
    expect(seen[0]).toMatchObject({ kind: 'read', max: 4096 })
    expect(String(seen[0].file)).toMatch(/[\\/]\.git[\\/]HEAD$/)
  })
})

describe('branchOf: the answer the GitHub handlers want', () => {
  const calls: string[][] = []
  const git = (out: string | Error): RunGit => (_cwd, args) => {
    calls.push(args)
    return out instanceof Error ? Promise.reject(out) : Promise.resolve(out)
  }
  beforeEach(() => { calls.length = 0 })

  it('a branch is the name, with no git started', async () => {
    head('r', 'ref: refs/heads/feat/x\n')
    expect(await branchOf(join(root, 'r'), () => git('other\n'))).toBe('feat/x')
    expect(calls).toEqual([])
  })

  it('a detached HEAD is null, with no git started', async () => {
    head('r', `${SHA}\n`)
    expect(await branchOf(join(root, 'r'), () => git('x\n'))).toBeNull()
    expect(calls).toEqual([])
  })

  it('anything else asks git the same question as before, and reads its answer the old way', async () => {
    head('r', 'ref: refs/heads/.invalid\n')
    expect(await branchOf(join(root, 'r'), () => git('reftable-branch\n'))).toBe('reftable-branch')
    expect(calls).toEqual([['rev-parse', '--abbrev-ref', 'HEAD']])
    expect(await branchOf(join(root, 'r'), () => git('HEAD\n'))).toBeNull()
    expect(await branchOf(join(root, 'r'), () => git('\n'))).toBeNull()
    await expect(branchOf(join(root, 'r'), () => git(new Error('not a git repository')))).rejects.toThrow(/not a git repository/)
  })

  it('a drive that did not answer starts no git: branchOf throws as a failed git does, and asks nothing', async () => {
    head('r', 'ref: refs/heads/main\n')
    const refusing: FileThreads = { submit: () => false, shutdown: () => {} }
    await expect(branchOf(join(root, 'r'), () => git('other\n'), refusing)).rejects.toThrow(/did not answer/)
    const failing: FileThreads = { submit: (_job, done) => { done({ kind: 'error', name: 'EIO' }); return true }, shutdown: () => {} }
    await expect(branchOf(join(root, 'r'), () => git('other\n'), failing)).rejects.toThrow(/did not answer/)
    expect(calls).toEqual([]) // no program start on the main thread
  })

  it('the ask-git case, with the app\'s own runner and a file thread that refuses: branchOf throws as git saying nothing, and no git is started here', async () => {
    head('r', 'ref: refs/heads/.invalid\n')
    const sent: unknown[] = []
    const refusing: FileThreads = { submit: (job) => { sent.push(job); return false }, shutdown: () => {} }
    const run = () => defaultGitRun({ platform: 'linux', env: { PATH: '/usr/bin' }, isFile: (p) => p === '/usr/bin/git', threads: () => refusing })
    await expect(branchOf(join(root, 'r'), run)).rejects.toSatisfy(isGitNotAnswered)
    expect(sent.filter((j) => (j as { kind?: string }).kind === 'git')).toHaveLength(1)
  })

  it('the handlers use it for both reads and keep their old answers when it throws', () => {
    // The two call sites in github-handlers.ts (source-level: the handlers need the whole app to run).
    const src = readFileSync(join(__dirname, '..', '..', '..', 'src', 'main', 'ipc', 'github-handlers.ts'), 'utf8').replace(/\r\n/g, '\n')
    expect(src).toMatch(/async function readCurrentBranch[\s\S]*?branchOf\(cwd, defaultGitRun\)[\s\S]*?\?\? 'main'[\s\S]*?catch \{\s*return 'main'/)
    expect(src).toMatch(/getBranch: async \(sessionId\) => \{[\s\S]*?branchOf\(cwd, defaultGitRun\)[\s\S]*?catch \{\s*return null/)
    expect(src).not.toMatch(/rev-parse', '--abbrev-ref', 'HEAD'\]/)
  })
})

describe.runIf(process.platform === 'win32')('Windows: reads never hold HEAD between turns', () => {
  it('200 reads beside a loop that switches the branch the way git does: no switch fails', async () => {
    head('r', 'ref: refs/heads/b0\n')
    const dir = join(root, 'r', '.git')
    let failed = 0
    let switched = 0
    let stop = false
    const switcher = (async () => {
      for (let i = 1; !stop; i++) {
        writeFileSync(join(dir, 'HEAD.lock'), `ref: refs/heads/b${i}\n`)
        try { renameSync(join(dir, 'HEAD.lock'), join(dir, 'HEAD')); switched++ } catch { failed++ }
        await new Promise((r) => setImmediate(r))
      }
    })()
    const names: string[] = []
    for (let batch = 0; batch < 20; batch++) {
      const results = await Promise.all(Array.from({ length: 10 }, () => branchFromHead(join(root, 'r'))))
      for (const r of results) if (r.kind === 'branch') names.push(r.name)
      await new Promise((r) => setImmediate(r))
    }
    stop = true
    await switcher
    expect(names.length).toBe(200)
    expect(switched).toBeGreaterThan(0)
    expect(failed).toBe(0)
  })
})
