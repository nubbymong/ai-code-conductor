// HOST QUARANTINE: starts the real git through the worker's git job (spawnSync in the thread's own function) in temp repositories. [CI] [VM] only -- never run on the owner's machine.
// The worker's git job starts git from the file thread, so the start is not made on the main thread (GITS42
// pull request 1, 2.1.3-beta.42, #826). tests/unit/main/file-thread.test.ts holds its refusals, its limits
// and the lane it goes to with a stand-in for child_process and no process made; this file is the one that
// makes one, so it runs in CI only (Windows, macOS and Linux runners all have git).
// Repositories are made in the test's own temp folder, with no user or system configuration read.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, afterAll, vi } from 'vitest'
import { createRequire } from 'node:module'
import * as realFs from 'node:fs'
import * as nodePath from 'node:path'
import { join, resolve, dirname, basename, delimiter } from 'node:path'
import { tmpdir } from 'node:os'

const SRC = resolve(__dirname, '..', '..', '..', 'src', 'main')
const req = createRequire(join(SRC, 'x.js'))
type Answer = Record<string, any>
const W = req('./file-thread-worker.cjs') as { runJob: (job: unknown, fs: unknown, path: unknown) => Answer }

const GIT_NAME = process.platform === 'win32' ? 'git.exe' : 'git'
/** The git a user would run: the first absolute folder of PATH that has one (findGit's rule, written out). */
function findGitOnPath(): string | null {
  for (const dir of (process.env.PATH ?? process.env.Path ?? '').split(delimiter)) {
    if (!dir || !nodePath.isAbsolute(dir)) continue
    const candidate = join(dir.replace(/^"(.*)"$/, '$1'), GIT_NAME)
    try { if (realFs.statSync(candidate).isFile()) return candidate } catch { /* not there */ }
  }
  return null
}
const GIT = findGitOnPath()

const temps: string[] = []
afterAll(() => {
  // Only a folder this file made (its own prefix, directly in the temp folder) is removed.
  for (const t of temps) if (dirname(t) === tmpdir() && /^ccc-test-git-real-/.test(basename(t))) realFs.rmSync(t, { recursive: true, force: true })
})
function folder(): string {
  const d = realFs.mkdtempSync(join(tmpdir(), 'ccc-test-git-real-'))
  temps.push(d)
  return d
}

/** The environment of a run here: this process's, with no configuration of the user's or the system's read and no repository above the temp folder found. */
function env(ceiling: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (typeof v === 'string' && !k.toUpperCase().startsWith('GIT_')) out[k] = v
  out.GIT_CONFIG_NOSYSTEM = '1'
  out.GIT_CONFIG_GLOBAL = process.platform === 'win32' ? 'NUL' : '/dev/null'
  out.GIT_CEILING_DIRECTORIES = ceiling
  out.GIT_TERMINAL_PROMPT = '0'
  return out
}
const git = (cwd: string, args: string[], over: Record<string, unknown> = {}): Answer =>
  W.runJob({ kind: 'git', file: cwd, program: GIT, args, timeoutMs: 30_000, maxBytes: 1 << 20, env: env(dirname(cwd)), notAfter: Date.now() + 60_000, endBy: null, ...over }, realFs, nodePath)
const CONFIG = ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', '-c', 'init.defaultBranch=main']

describe.runIf(GIT !== null)('the worker\'s git job starts a real git', () => {
  it('runs in the working folder, answers its exit code 0 and what it wrote as bytes, and has no error', () => {
    const repo = folder()
    expect(git(repo, [...CONFIG, 'init', '-q'])).toMatchObject({ kind: 'git', code: 0, error: null })
    const top = git(repo, ['rev-parse', '--show-toplevel'])
    expect(top).toMatchObject({ kind: 'git', code: 0, error: null })
    expect(Buffer.isBuffer(top.bytes) || top.bytes instanceof Uint8Array).toBe(true)
    expect(realFs.realpathSync.native(Buffer.from(top.bytes).toString('utf8').trim())).toBe(realFs.realpathSync.native(repo))
  })

  it('a git that ends with an exit code that is not 0 answers the code TOGETHER with its error text', () => {
    const notRepo = folder()
    const a = git(notRepo, ['rev-parse', 'HEAD'])
    expect(a.kind).toBe('git')
    expect(a.error).toBeNull()
    expect(a.code).toBe(128)
    expect(a.text).toMatch(/not a git repository/i)
    expect(a.bytes.length).toBe(0)
  })

  it('the work of a repository is read the way the Local Git section needs it: status, a branch, a commit, the stash and the log', () => {
    const repo = folder()
    git(repo, [...CONFIG, 'init', '-q'])
    realFs.writeFileSync(join(repo, 'a.txt'), 'one\n')
    git(repo, ['add', 'a.txt'])
    expect(git(repo, [...CONFIG, 'commit', '-q', '-m', 'first: one|two'])).toMatchObject({ code: 0, error: null })
    realFs.writeFileSync(join(repo, 'a.txt'), 'two\n')
    realFs.writeFileSync(join(repo, 'new.txt'), 'x\n')
    const status = git(repo, ['--no-pager', '-c', 'core.fsmonitor=false', 'status', '--porcelain'])
    expect(Buffer.from(status.bytes).toString('utf8').split(/\r?\n/).filter(Boolean).sort()).toEqual([' M a.txt', '?? new.txt'])
    const branch = git(repo, ['rev-parse', '--abbrev-ref', 'HEAD'])
    expect(Buffer.from(branch.bytes).toString('utf8').trim()).toBe('main')
    const log = git(repo, ['log', '-5', '--format=%H|%s|%ct'])
    expect(Buffer.from(log.bytes).toString('utf8')).toMatch(/^[0-9a-f]{40}\|first: one\|two\|\d+\r?\n$/)
    expect(git(repo, ['stash', 'list'])).toMatchObject({ code: 0, error: null })
    expect(git(repo, ['rev-list', '--left-right', '--count', 'HEAD...@{upstream}'])).toMatchObject({ kind: 'git', error: null })
  })

  it('a path with characters outside ASCII comes back whole: the bytes are git\'s own, and they decode once', () => {
    const repo = folder()
    git(repo, [...CONFIG, 'init', '-q'])
    const name = '\u00e9-\u65e5\u672c-\u{1f600}.txt'
    realFs.writeFileSync(join(repo, name), 'x\n')
    const a = git(repo, ['-c', 'core.quotepath=false', 'status', '--porcelain'])
    expect(a).toMatchObject({ code: 0, error: null })
    expect(Buffer.from(a.bytes).toString('utf8').trim()).toBe(`?? ${name}`)
  })

  it('output past the bound is ENOBUFS and none of it is sent (the bound is never cut into)', () => {
    const repo = folder()
    git(repo, [...CONFIG, 'init', '-q'])
    realFs.writeFileSync(join(repo, 'big.txt'), 'y'.repeat(8000))
    git(repo, ['add', 'big.txt'])
    git(repo, [...CONFIG, 'commit', '-q', '-m', 'big'])
    const small = git(repo, ['show', 'HEAD:big.txt'], { maxBytes: 1024 })
    expect(small).toMatchObject({ kind: 'git', code: null, error: 'ENOBUFS' })
    expect(small.bytes.length).toBe(0)
    const whole = git(repo, ['show', 'HEAD:big.txt'])
    expect(whole).toMatchObject({ code: 0, error: null })
    expect(whole.bytes.length).toBe(8000)
  })

  it('a working folder that is gone is a git that could not be started: ENOENT, as a missing program is', () => {
    const gone = join(folder(), 'not-there')
    expect(git(gone, ['status'])).toMatchObject({ kind: 'git', code: null, error: 'ENOENT' })
  })

  it('a file in the working folder is never run as a git command: the program lookup leaves the working folder out, whatever environment came', () => {
    const repo = folder()
    git(repo, [...CONFIG, 'init', '-q'])
    const marker = join(repo, 'decoy-ran.txt')
    const script = process.platform === 'win32'
      ? { name: 'git-decoy.bat', text: `@echo off\r\necho ran> "${marker}"\r\n` }
      : { name: 'git-decoy', text: `#!/bin/sh\necho ran > '${marker}'\n` }
    realFs.writeFileSync(join(repo, script.name), script.text, { mode: 0o755 })
    const loose = env(dirname(repo))
    for (const k of Object.keys(loose)) if (k.toUpperCase() === 'NODEFAULTCURRENTDIRECTORYINEXEPATH') delete loose[k]
    const a = git(repo, ['decoy'], { env: loose })
    expect(a.kind).toBe('git')
    expect(a.code).not.toBe(0)
    expect(realFs.existsSync(marker)).toBe(false)
  })
})
