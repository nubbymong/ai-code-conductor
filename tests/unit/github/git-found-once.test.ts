/**
 * The local-git runner finds git ONCE per process, off the main thread (FRZ40 pull request 2,
 * 2.1.3-beta.40).
 *
 * Why: defaultGitRun looked git up with a synchronous stat down PATH, once per runner, and the GitHub
 * handlers make a fresh runner for every call (the branch read of each sync, each registration). On a
 * machine with 86 PATH folders that is up to 86 stats on the main thread per run, each a wait for the
 * drive if one does not answer.
 *
 * What is held here (github/session/git-found-once.ts, repo-detector.ts defaultGitRun):
 *  - 20 runners over an 86-folder PATH make ONE lookup, and two first uses at the same moment share it;
 *  - the folders searched are the ones findGit searches, in its order (the lookup takes its candidates
 *    from findGit itself): a relative or empty PATH folder and the working folder are never searched;
 *  - PATH changed means looked up again, and a start that says ENOENT means looked up again, once;
 *  - no synchronous file call is made;
 *  - a runner given its own file test (the tests' seam) keeps its own lookup, as before.
 *
 * `node:fs/promises` stat is a fake over a set of files, and the process start is a fake that can say
 * ENOENT. Nothing real is read or started.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  files: new Set<string>(),
  stats: [] as string[],
  syncCalls: 0,
  spawn: [] as Array<{ file: string; cwd: string }>,
  /** One entry per start, in order: what the start does ('ok' ends 0; 'enoent' says ENOENT). */
  script: [] as Array<'ok' | 'enoent'>,
  /** Holds each stat for a macrotask, so two lookups started together overlap. */
  slow: false,
}))

vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>()
  const stat = async (p: string) => {
    h.stats.push(String(p))
    if (h.slow) await new Promise((r) => setTimeout(r, 0))
    if (h.files.has(String(p).toLowerCase())) return { isFile: () => true }
    throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
  }
  return { ...real, stat, default: { ...real, stat } }
})

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>()
  const wrapped: Record<string, unknown> = { ...real }
  for (const name of Object.keys(real)) {
    const fn = (real as Record<string, unknown>)[name]
    if (name.endsWith('Sync') && typeof fn === 'function') wrapped[name] = (...a: unknown[]) => { h.syncCalls++; return (fn as (...x: unknown[]) => unknown)(...a) }
  }
  return { ...wrapped, default: wrapped }
})

vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  spawn: (file: string, _args: string[], opts: { cwd: string }) => {
    h.spawn.push({ file, cwd: opts.cwd })
    const how = h.script.shift() ?? 'ok'
    const on: Record<string, (v: unknown) => void> = {}
    const outOn: Record<string, (v: unknown) => void> = {}
    queueMicrotask(() => {
      if (how === 'enoent') on.error?.(Object.assign(new Error(`spawn ${file} ENOENT`), { code: 'ENOENT' }))
      else { outOn.data?.(Buffer.from('main\n')); on.close?.(0) }
    })
    return { stdout: { on: (ev: string, fn: (v: unknown) => void) => { outOn[ev] = fn } }, stderr: { on: () => {} }, on: (ev: string, fn: (v: unknown) => void) => { on[ev] = fn } }
  },
}))

import { defaultGitRun } from '../../../src/main/github/session/repo-detector'
import { lookUpGit, _resetGitFoundForTest } from '../../../src/main/github/session/git-found-once'
import { findGit } from '../../../src/main/review-diff'

const folders = (n: number): string[] => Array.from({ length: n }, (_, i) => `/opt/d${i}`)
const posixPath = (dirs: string[]): string => dirs.join(':')

beforeEach(() => {
  h.files = new Set()
  h.stats = []
  h.syncCalls = 0
  h.spawn = []
  h.script = []
  h.slow = false
  _resetGitFoundForTest()
})

describe('git is found once per process', () => {
  it('20 runners over an 86-folder PATH make one lookup, and every start uses the git it found', async () => {
    const dirs = folders(86)
    h.files.add('/opt/d85/git')
    const env = { PATH: posixPath(dirs) }
    for (let i = 0; i < 20; i++) await defaultGitRun({ platform: 'linux', env })('/repo', ['rev-parse', 'HEAD'])
    expect(h.stats).toHaveLength(86)
    expect(h.stats[0]).toBe('/opt/d0/git')
    expect(h.stats[85]).toBe('/opt/d85/git')
    expect(h.spawn.map((s) => s.file)).toEqual(Array(20).fill('/opt/d85/git'))
  })

  it('two first uses at the same moment share the one lookup', async () => {
    h.slow = true
    h.files.add('/opt/d39/git')
    const env = { PATH: posixPath(folders(40)) }
    await Promise.all([
      defaultGitRun({ platform: 'linux', env })('/a', ['status']),
      defaultGitRun({ platform: 'linux', env })('/b', ['status']),
      defaultGitRun({ platform: 'linux', env })('/c', ['status']),
    ])
    expect(h.stats).toHaveLength(40)
    expect(h.spawn.map((s) => s.cwd)).toEqual(['/a', '/b', '/c'])
  })

  it('no git: every run rejects, the folders are not walked again for 30 s, and a git installed since is found after that', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(5_000_000_000_000)
      const env: Record<string, string> = { PATH: posixPath(folders(5)) }
      await expect(defaultGitRun({ platform: 'linux', env })('/r', ['x'])).rejects.toThrow(/git was not found/)
      expect(h.stats).toHaveLength(5)
      await expect(defaultGitRun({ platform: 'linux', env })('/r', ['x'])).rejects.toThrow(/git was not found/)
      expect(h.stats).toHaveLength(5) // the answer "none" is kept for a short while
      expect(h.spawn).toEqual([])
      h.files.add('/opt/d2/git')
      vi.setSystemTime(5_000_000_000_000 + 30_000)
      await defaultGitRun({ platform: 'linux', env })('/r', ['x'])
      expect(h.spawn.map((x) => x.file)).toEqual(['/opt/d2/git'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('a relative or empty PATH folder and the working folder are never searched', async () => {
    h.files.add('/usr/bin/git')
    h.files.add('/repo/git')
    h.files.add('git')
    h.files.add('./git')
    const env = { PATH: ':.:rel:/usr/local/bin::/usr/bin' }
    await defaultGitRun({ platform: 'linux', env })('/repo', ['status'])
    expect(h.stats).toEqual(['/usr/local/bin/git', '/usr/bin/git'])
    expect(h.spawn[0].file).toBe('/usr/bin/git')
  })

  it('Windows: the same folders as findGit, with git.exe, quoted entries unquoted and %-entries left out', async () => {
    h.files.add('d:\\tools\\git\\git.exe')
    const env = { Path: '.;rel\\bin;%X%\\bin;"C:\\Program Files\\Git\\cmd";D:\\Tools\\Git;\\\\srv\\share\\bin' }
    await defaultGitRun({ platform: 'win32', env })('C:\\repo', ['status'])
    expect(h.stats).toEqual(['C:\\Program Files\\Git\\cmd\\git.exe', 'D:\\Tools\\Git\\git.exe'])
    expect(h.spawn[0].file).toBe('D:\\Tools\\Git\\git.exe')
  })

  it('makes no synchronous file call', async () => {
    h.files.add('/opt/d3/git')
    const before = h.syncCalls
    await defaultGitRun({ platform: 'linux', env: { PATH: posixPath(folders(4)) } })('/repo', ['status'])
    expect(h.syncCalls).toBe(before)
  })
})

describe('looked up again', () => {
  it('when PATH changes: the next run reads the new PATH, not the one it kept', async () => {
    h.files.add('/old/git')
    h.files.add('/new/git')
    const env: Record<string, string> = { PATH: '/old' }
    await defaultGitRun({ platform: 'linux', env })('/repo', ['status'])
    expect(h.spawn[0].file).toBe('/old/git')
    env.PATH = '/new'
    await defaultGitRun({ platform: 'linux', env })('/repo', ['status'])
    expect(h.spawn[1].file).toBe('/new/git')
    // And back: that is another PATH again.
    env.PATH = '/old'
    await defaultGitRun({ platform: 'linux', env })('/repo', ['status'])
    expect(h.spawn[2].file).toBe('/old/git')
  })

  it('when a start says ENOENT: once, and the start is made again with what the new lookup found', async () => {
    h.files.add('/a/git')
    const env = { PATH: '/a:/b' }
    await defaultGitRun({ platform: 'linux', env })('/repo', ['status'])
    expect(h.spawn.map((s) => s.file)).toEqual(['/a/git'])
    // git moves from /a to /b; the kept path no longer starts.
    h.files.delete('/a/git')
    h.files.add('/b/git')
    h.script = ['enoent']
    const before = h.stats.length
    await expect(defaultGitRun({ platform: 'linux', env })('/repo', ['status'])).resolves.toBe('main\n')
    expect(h.spawn.map((s) => s.file)).toEqual(['/a/git', '/a/git', '/b/git'])
    expect(h.stats.length - before).toBe(2) // one lookup: /a then /b
    // The next run uses the new one, with no lookup.
    const mid = h.stats.length
    await defaultGitRun({ platform: 'linux', env })('/repo', ['status'])
    expect(h.stats).toHaveLength(mid)
    expect(h.spawn.at(-1)!.file).toBe('/b/git')
  })

  it('a second ENOENT is the run\'s answer: no third start, and one lookup only', async () => {
    h.files.add('/a/git')
    const env = { PATH: '/a:/c' }
    await defaultGitRun({ platform: 'linux', env })('/repo', ['status'])
    h.files.delete('/a/git')
    h.files.add('/c/git')
    h.script = ['enoent', 'enoent']
    const run = defaultGitRun({ platform: 'linux', env })
    await expect(run('/repo', ['status'])).rejects.toMatchObject({ code: 'ENOENT' })
    expect(h.spawn.filter((s) => s.file === '/c/git')).toHaveLength(1)
    expect(h.spawn).toHaveLength(3)
  })

  it('the same git found again after an ENOENT (a folder that is gone): no second start, the original error', async () => {
    h.files.add('/a/git')
    const env = { PATH: '/a' }
    h.script = ['enoent']
    await expect(defaultGitRun({ platform: 'linux', env })('/gone', ['status'])).rejects.toMatchObject({ code: 'ENOENT' })
    expect(h.spawn).toHaveLength(1)
  })
})

describe('the folders findGit searches, in its order', () => {
  const sets: Array<{ platform: NodeJS.Platform; path: string | undefined; files: string[] }> = [
    { platform: 'linux', path: '/usr/local/bin:/usr/bin:/bin', files: ['/bin/git', '/usr/bin/git'] },
    { platform: 'linux', path: ':.:rel:/x::/y:%ABC%/z:/w', files: ['/w/git', '/y/git'] },
    { platform: 'linux', path: undefined, files: [] },
    { platform: 'linux', path: '/a:/b', files: [] },
    { platform: 'win32', path: '.;rel\\bin;%X%\\bin;"C:\\Git\\cmd";D:\\Other; E:\\Spaced ;\\\\srv\\share\\bin;\\\\?\\x', files: ['d:\\other\\git.exe', 'e:\\spaced\\git.exe', '\\\\srv\\share\\bin\\git.exe'] },
    { platform: 'win32', path: '', files: [] },
    { platform: 'win32', path: 'C:/Git/cmd;C:\\Other', files: ['c:\\git\\cmd\\git.exe'] },
  ]
  for (const [i, s] of sets.entries()) {
    it(`case ${i + 1} (${s.platform}): the same answer as findGit`, async () => {
      const set = new Set(s.files.map((f) => f.toLowerCase()))
      const mine = await lookUpGit(s.path, s.platform, async (p) => set.has(p.toLowerCase()))
      expect(mine).toBe(findGit(s.path, s.platform, (p) => set.has(p.toLowerCase())))
    })
  }

  it('a file test that throws or rejects reads as "not there", as in findGit', async () => {
    const mine = await lookUpGit('/a:/b', 'linux', async (p) => { if (p === '/a/git') throw new Error('EACCES'); return p === '/b/git' })
    expect(mine).toBe('/b/git')
    expect(await lookUpGit('/a', 'linux', () => { throw new Error('sync throw') })).toBeNull()
  })
})

describe('a runner given its own file test keeps its own lookup (the tests\' seam)', () => {
  it('two runners with different file tests find different gits, and neither is kept for the process', async () => {
    await defaultGitRun({ platform: 'linux', env: { PATH: '/a' }, isFile: (p) => p === '/a/git' })('/r', ['x'])
    await defaultGitRun({ platform: 'linux', env: { PATH: '/a' }, isFile: (p) => p === '/zzz' })('/r', ['x']).catch(() => {})
    expect(h.spawn.map((s) => s.file)).toEqual(['/a/git'])
    expect(h.stats).toEqual([]) // the module's file test was never asked
  })
})
