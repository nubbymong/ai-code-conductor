// HOST QUARANTINE: runs the Local Git look with the real git (through the worker's git job) in temp repositories, one of them with a filter and a submodule. [CI] [VM] only -- never run on the owner's machine.
// The panel's runs carry the review reader's switches (repo-detector.ts, local-git-reader.ts). The other files of
// this folder hold them with a stand-in for git; this one asks a real git, on Windows, macOS and Linux, that no
// program a project's filter names is started by a look, that the changed files are still listed, and that the
// index is not written. Every repository is made in this file's own temp folder.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, afterAll, vi } from 'vitest'
import { createRequire } from 'node:module'
import * as realFs from 'node:fs'
import * as nodePath from 'node:path'
import { join, resolve, dirname, basename } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { defaultGitRun } from '../../../src/main/github/session/repo-detector'
import { readLocalGitState } from '../../../src/main/github/session/local-git-reader'
import type { FileThreads } from '../../../src/main/file-thread'

const req = createRequire(resolve(__dirname, '..', '..', '..', 'src', 'main', 'x.js'))
const W = req('./file-thread-worker.cjs') as { runJob: (job: unknown, fs: unknown, path: unknown) => never }
/** The app's git job, run here and now. */
const threads: FileThreads = { submit: (job, done) => { done(W.runJob(job, realFs, nodePath)); return true }, shutdown: () => {} }

const temps: string[] = []
afterAll(() => {
  // Only a folder this file made (its own prefix, directly in the temp folder) is removed.
  for (const t of temps) if (dirname(t) === tmpdir() && /^ccc-test-local-git-/.test(basename(t))) realFs.rmSync(t, { recursive: true, force: true })
})

/** A temp folder with a home of its own for git (no user configuration) and the repositories of one test. */
function world(): { root: string; env: Record<string, string>; git: (cwd: string, ...args: string[]) => string } {
  const root = realFs.mkdtempSync(join(tmpdir(), 'ccc-test-local-git-'))
  temps.push(root)
  const home = join(root, 'home')
  realFs.mkdirSync(home)
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (typeof v === 'string' && !k.toUpperCase().startsWith('GIT_')) env[k] = v
  Object.assign(env, { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: home })
  const git = (cwd: string, ...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', '-c', 'protocol.file.allow=always', ...args], { cwd, env, encoding: 'utf8' })
  return { root, env, git }
}

/** Writes content of the same length to the file and dates it away from the last write, so git has to read the content to compare it
 *  (a change of size is answered without reading, and starts no filter). */
let ticks = 0
function rewrite(file: string, text: string): void {
  realFs.writeFileSync(file, text)
  const at = new Date(Date.now() + ++ticks * 60_000)
  realFs.utimesSync(file, at, at)
}

/** A repository with one committed file a filter of its own would read: the filter appends to `marker` whenever it runs. */
function filtered(w: ReturnType<typeof world>, filterName: string): { repo: string; marker: string; file: string } {
  const repo = join(w.root, 'repo')
  realFs.mkdirSync(repo)
  w.git(repo, 'init', '-q')
  w.git(repo, 'config', 'core.autocrlf', 'false')
  const file = join(repo, 'a.txt')
  realFs.writeFileSync(file, 'one\n')
  w.git(repo, 'add', 'a.txt')
  w.git(repo, 'commit', '-q', '-m', 'first')
  realFs.writeFileSync(join(repo, '.git', 'info', 'attributes'), `*.txt filter=${filterName}\n`)
  w.git(repo, 'config', `filter.${filterName}.clean`, 'echo ran >> ../filter-ran; cat')
  rewrite(file, 'two\n')
  return { repo, marker: join(w.root, 'filter-ran'), file }
}

const look = (w: ReturnType<typeof world>, repo: string) => readLocalGitState(repo, defaultGitRun({ env: w.env, threads: () => threads }))

describe('the Local Git look with a real git', () => {
  it('lists the changed files, starts no filter of the project and leaves the index as it was', async () => {
    const w = world()
    const { repo, marker, file } = filtered(w, 'mark')
    const index = realFs.readFileSync(join(repo, '.git', 'index'))
    const state = await look(w, repo)
    expect(state.branch).toBe('main')
    expect(state.unstaged).toEqual(['a.txt'])
    expect(state.filesNotShown).toBeUndefined()
    expect(realFs.existsSync(marker)).toBe(false)
    expect(realFs.readFileSync(join(repo, '.git', 'index')).equals(index)).toBe(true)
    // The control: git's own status of the same folder does start the filter.
    rewrite(file, 'six\n')
    w.git(repo, 'status', '--porcelain')
    expect(realFs.existsSync(marker)).toBe(true)
  })

  it('a filter with a name the panel cannot write: the files are not shown, and nothing is started', async () => {
    const w = world()
    const { repo, marker } = filtered(w, 'odd:name')
    const state = await look(w, repo)
    expect(state).toMatchObject({ branch: 'main', filesNotShown: true, unstaged: [] })
    expect(state.recentCommits).toHaveLength(1)
    expect(realFs.existsSync(marker)).toBe(false)
  })

  it('a change inside a submodule is not counted, and a new commit in it is', async () => {
    const w = world()
    const sub = join(w.root, 'sub')
    realFs.mkdirSync(sub)
    w.git(sub, 'init', '-q')
    realFs.writeFileSync(join(sub, 's.txt'), 's\n')
    w.git(sub, 'add', 's.txt')
    w.git(sub, 'commit', '-q', '-m', 'sub')
    const repo = join(w.root, 'repo')
    realFs.mkdirSync(repo)
    w.git(repo, 'init', '-q')
    w.git(repo, 'submodule', 'add', '-q', sub, 'lib')
    w.git(repo, 'commit', '-q', '-m', 'with a submodule')
    rewrite(join(repo, 'lib', 's.txt'), 'x\n')
    expect((await look(w, repo)).unstaged).toEqual([])
    w.git(join(repo, 'lib'), 'commit', '-q', '-am', 'a new commit')
    expect((await look(w, repo)).unstaged).toEqual(['lib'])
  })
})
