import { describe, it, expect, vi } from 'vitest'
import { readLocalGitState } from '../../../src/main/github/session/local-git-reader'
import { GitNotAnswered, isGitNotAnswered } from '../../../src/main/github/session/git-not-answered'
import { filterOverrides } from '../../../src/main/review-diff'

/** git's answer to `config --get-regexp` with nothing matching: exit 1. */
const noMatch = (): Error => Object.assign(new Error('git exited 1'), { exitCode: 1 })
const CONFIG = ['config', '--name-only', '--get-regexp', '^filter\\.']
const STATUS = ['status', '--porcelain', '--ignore-submodules=dirty']

/** A runner that answers each question by what it asks, and keeps the list of them. `filters` is the config read's answer. */
function asked(filters: (args: string[]) => string | Promise<string> = () => { throw noMatch() }) {
  const calls: string[][] = []
  const run = vi.fn(async (_cwd: string, args: string[]): Promise<string> => {
    calls.push(args)
    if (args[0] === 'config') return filters(args)
    if (args[0] === 'rev-parse') return 'main\n'
    if (args[0] === 'rev-list') return '2\t1\n'
    if (args.includes('status')) return ' M a.ts\n?? b.ts\n'
    if (args[0] === 'stash') return 'stash@{0}: one\n'
    return 'abc1234abc|a subject|1700000000\n'
  })
  const statusRuns = () => calls.filter((a) => a.includes('status'))
  return { run, calls, statusRuns }
}

describe('readLocalGitState', () => {
  it('parses branch + ahead/behind + status + stash + recent commits', async () => {
    // Porcelain format: XY<space>filename where X=index column, Y=worktree column.
    //   'M  src/a.ts'  → index modified → staged
    //   '?? new.ts'    → untracked
    //   'A  staged.ts' → index added → staged
    const run = vi.fn()
      .mockResolvedValueOnce('feature/x\n')
      .mockResolvedValueOnce('3\t1\n')
      .mockRejectedValueOnce(noMatch())
      .mockResolvedValueOnce('M  src/a.ts\n?? new.ts\nA  staged.ts\n M wd.ts\n')
      .mockResolvedValueOnce('stash@{0}: one\nstash@{1}: two\n')
      .mockResolvedValueOnce('abc123abc|fix thing|1700000000\n')
    const state = await readLocalGitState('/tmp', run)
    expect(state.branch).toBe('feature/x')
    expect(state.ahead).toBe(3)
    expect(state.behind).toBe(1)
    expect(state.staged).toEqual(expect.arrayContaining(['src/a.ts', 'staged.ts']))
    expect(state.unstaged).toContain('wd.ts')
    expect(state.untracked).toContain('new.ts')
    expect(state.stashCount).toBe(2)
    expect(state.recentCommits[0].sha).toBe('abc123a')
  })

  it('falls back to empty state when not a repo', async () => {
    const run = vi.fn().mockRejectedValue(new Error('not a git repo'))
    const s = await readLocalGitState('/tmp', run)
    expect(s.branch).toBeUndefined()
    expect(s.ahead).toBe(0)
    expect(s.behind).toBe(0)
    expect(s.staged).toEqual([])
  })

  // git said nothing (GITS42): the file thread did not answer in time. That is not "this is no repository":
  // the empty state would blank the Local Git section, which keeps what it had instead (the handler answers
  // { ok: false } and the renderer keeps its last state).
  it('git saying nothing (the thread did not answer) is not the empty state: it is thrown, at any run but the filter read', async () => {
    // Run 2 is the filter read: see 'a filter read that gave no answer'.
    for (const at of [0, 1, 3, 4, 5]) {
      let n = 0
      const run = vi.fn(async (): Promise<string> => {
        if (n++ === at) throw new GitNotAnswered('EGIVENUP')
        return n === 1 ? 'main\n' : ''
      })
      const err = await readLocalGitState('/tmp', run).catch((e: unknown) => e)
      expect(isGitNotAnswered(err), `run ${at}`).toBe(true)
      expect(run).toHaveBeenCalledTimes(at + 1) // the look ends at the first one: nothing is queued behind it
    }
  })

  it('git saying something (an error of its own, at any run) is read as before', async () => {
    const run = vi.fn().mockResolvedValueOnce('main\n').mockRejectedValueOnce(new Error('no upstream')).mockRejectedValueOnce(noMatch()).mockResolvedValueOnce('').mockRejectedValueOnce(new Error('no stash')).mockRejectedValueOnce(new Error('no commits'))
    const s = await readLocalGitState('/tmp', run)
    expect(s).toMatchObject({ branch: 'main', ahead: 0, behind: 0, stashCount: 0, recentCommits: [] })
  })

  // Changes inside a submodule are not looked at, so a project that has one and no change of its own says so.
  it('a project with no change of its own is asked for submodules, by the file of its last commit', async () => {
    const asks = ['config', '--blob', 'HEAD:.gitmodules', '--name-only', '--get-regexp', '^submodule\\..*\\.path$']
    for (const [answer, told] of [['submodule.lib.path\n', true], [null, undefined]] as const) {
      const calls: string[][] = []
      const run = async (_cwd: string, args: string[]): Promise<string> => {
        calls.push(args)
        if (args[0] === 'rev-parse') return 'main\n'
        if (args[1] === '--blob' && answer !== null) return answer
        if (args[0] === 'config') throw noMatch()
        return ''
      }
      expect((await readLocalGitState('/tmp', run)).submodulesNotRead, String(answer)).toBe(told)
      expect(calls.filter((c) => c.includes('--blob'))).toEqual([asks])
    }
  })

  it('a project with changes, or whose files are not shown, is not asked for submodules', async () => {
    const changed = asked()
    expect(await readLocalGitState('/tmp', changed.run)).not.toHaveProperty('submodulesNotRead')
    const odd = asked(() => 'filter.a b.clean\n')
    expect(await readLocalGitState('/tmp', odd.run)).toMatchObject({ filesNotShown: true })
    expect([...changed.calls, ...odd.calls].filter((c) => c.includes('--blob'))).toEqual([])
  })

  it('tolerates missing upstream (ahead/behind stay 0)', async () => {
    const run = vi.fn()
      .mockResolvedValueOnce('main\n')
      .mockRejectedValueOnce(new Error('no upstream configured'))
      .mockRejectedValueOnce(noMatch()) // no filter
      .mockResolvedValueOnce('') // empty status
      .mockResolvedValueOnce('') // empty stash
      .mockResolvedValueOnce('') // empty log
    const s = await readLocalGitState('/tmp', run)
    expect(s.branch).toBe('main')
    expect(s.ahead).toBe(0)
    expect(s.behind).toBe(0)
  })
})

describe('the changed files are read with the review reader\'s switches', () => {
  const SET = 'filter.lfs.clean\nfilter.lfs.process\nfilter.lfs.required\nfilter.crypt.smudge\n'

  it('lists the changed files with the review reader\'s switches', async () => {
    const t = asked(() => SET)
    const s = await readLocalGitState('/repo', t.run)
    expect(t.calls.map((a) => a[0] === '-c' ? 'status' : a[0])).toEqual(['rev-parse', 'rev-list', 'config', 'status', 'stash', 'log'])
    expect(t.calls[2]).toEqual(CONFIG)
    const overrides = filterOverrides(SET) as string[]
    expect(overrides).toContain('filter.lfs.process=')
    expect(t.calls[3]).toEqual([...overrides, ...STATUS])
    expect(s).toMatchObject({ branch: 'main', unstaged: ['a.ts'], untracked: ['b.ts'] })
    expect(s.filesNotShown).toBeUndefined()
  })

  it('a project with no filter: the status run carries no filter switch', async () => {
    const t = asked()
    const s = await readLocalGitState('/repo', t.run)
    expect(t.statusRuns()).toEqual([STATUS])
    expect(s.filesNotShown).toBeUndefined()
  })

  /** What the section keeps showing when the changed files are not read. */
  const rest = { branch: 'main', ahead: 2, behind: 1, stashCount: 1, staged: [], unstaged: [], untracked: [], filesNotShown: true }

  it('a filter with a name the panel cannot write: no status run, the files are not shown, the rest is as before', async () => {
    const t = asked(() => 'filter.odd:name.clean\n')
    const s = await readLocalGitState('/repo', t.run)
    expect(t.statusRuns()).toEqual([])
    expect(s).toMatchObject(rest)
    expect(s.recentCommits.map((c) => c.sha)).toEqual(['abc1234'])
  })

  it('a filter with a name the panel cannot write, a blank after a dot in it: no status run, the files are not shown', async () => {
    for (const blank of ['\u00a0', '\u3000', '\ufeff', '\f', '\v', ' ']) {
      // git answers with the names alone when it is asked for names, else with each name and its value.
      const t = asked((args) => 'filter.x.y' + blank + 'z.clean' + (args.includes('--name-only') ? '' : ' run-me') + '\n')
      const s = await readLocalGitState('/repo', t.run)
      expect(t.statusRuns(), JSON.stringify(blank)).toEqual([])
      expect(s, JSON.stringify(blank)).toMatchObject(rest)
    }
  })

  it('a filter read that gave no answer: no status run, the files are not shown, the rest is as before', async () => {
    for (const failure of [new GitNotAnswered('EGIVENUP'), Object.assign(new Error('git exited 128'), { exitCode: 128 }), new Error('git could not be run (ENOBUFS)')]) {
      const t = asked(() => { throw failure })
      const s = await readLocalGitState('/repo', t.run)
      expect(t.statusRuns(), failure.message).toEqual([])
      expect(s, failure.message).toMatchObject(rest)
    }
  })

  it('more filters than one run takes: no status run, the files are not shown', async () => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => `filter.f${i}.clean\n`).join('')
    const many = asked(() => lines(30))
    await readLocalGitState('/repo', many.run)
    expect(many.statusRuns()).toHaveLength(1)
    const over = asked(() => lines(31))
    expect(await readLocalGitState('/repo', over.run)).toMatchObject(rest)
    expect(over.statusRuns()).toEqual([])
  })
})
