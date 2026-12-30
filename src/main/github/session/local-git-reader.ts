import type { LocalGitState } from '../../../shared/github-types'
import type { RunGit } from './repo-detector'
import { isGitNotAnswered } from './git-not-answered'
import { filterOverrides } from '../../review-diff'

const EMPTY: LocalGitState = {
  ahead: 0,
  behind: 0,
  staged: [],
  unstaged: [],
  untracked: [],
  stashCount: 0,
  recentCommits: [],
}

/** The most arguments the filter switches may add to a run: 30 drivers of eight each. The file thread takes 256
 *  arguments of a git run (file-thread-worker.cjs). */
const FILTER_ARGS_MAX = 240

/**
 * The switches that leave every filter driver git reads for this folder empty, as a review's read of it does, so
 * `git status` starts none. null when that cannot be done, and status is then not run: a driver's name cannot be
 * written, there are more drivers than a run takes, or the read of them gave no answer.
 */
async function filtersLeftEmpty(cwd: string, run: RunGit): Promise<string[] | null> {
  let lines = ''
  try {
    lines = await run(cwd, ['config', '--name-only', '--get-regexp', '^filter\\.'])
  } catch (err) {
    // git config exits 1 when no key matches: there is no filter.
    if ((err as { exitCode?: unknown }).exitCode !== 1) return null
  }
  const switches = filterOverrides(lines)
  return switches && switches.length <= FILTER_ARGS_MAX ? switches : null
}

/** Does the last commit name submodules? Asked of its .gitmodules, whatever folder of the project `cwd` is. */
async function namesSubmodules(cwd: string, run: RunGit): Promise<boolean> {
  try {
    return (await run(cwd, ['config', '--blob', 'HEAD:.gitmodules', '--name-only', '--get-regexp', '^submodule\\..*\\.path$'])).trim() !== ''
  } catch (err) {
    if (isGitNotAnswered(err)) throw err
    return false // no such file, no submodule in it, or no commit yet
  }
}

/**
 * Reads a local git repo's working-tree state via a caller-provided runner.
 *
 * Each git invocation is guarded independently: the branch must succeed for
 * the function to return populated data at all; ahead/behind, stash, and
 * recent-commits failures degrade to defaults so a repo with no upstream
 * or no stash still produces a useful state.
 *
 * Porcelain status parsing follows the canonical `XY filename` format where
 * X is the index column (staged) and Y is the worktree column (unstaged).
 *
 * Status is asked with every filter driver empty (filtersLeftEmpty) and without
 * looking inside a submodule's own work tree (a new commit in one is counted): a
 * project that names submodules and has no change of its own gets `submodulesNotRead`.
 * When the filters cannot be emptied, no status is run: `filesNotShown` is set
 * and the rest is read as before.
 *
 * git that said NOTHING (the file thread refused the run, failed with it out or did not
 * answer in time: GitNotAnswered, GITS42) is not "this is no repository": it is thrown, at
 * whichever run it was, and the look ends there (nothing more is queued behind a lane that
 * does not answer). The one exception is the read of the filters, which is answered as
 * above. The handler answers { ok: false } and the section keeps the
 * state it had; the empty state is for git saying so.
 */
export async function readLocalGitState(cwd: string, run: RunGit): Promise<LocalGitState> {
  try {
    const branch = (await run(cwd, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim()

    let ahead = 0
    let behind = 0
    try {
      const ab = (
        await run(cwd, ['rev-list', '--left-right', '--count', 'HEAD...@{upstream}'])
      ).trim()
      const parts = ab.split(/\s+/)
      ahead = Number(parts[0]) || 0
      behind = Number(parts[1]) || 0
    } catch (err) {
      if (isGitNotAnswered(err)) throw err
      /* no upstream configured — leave defaults */
    }

    const filters = await filtersLeftEmpty(cwd, run)
    const status = filters ? await run(cwd, [...filters, 'status', '--porcelain', '--ignore-submodules=dirty']) : ''
    const staged: string[] = []
    const unstaged: string[] = []
    const untracked: string[] = []
    for (const line of status.split('\n')) {
      if (!line) continue
      const prefix = line.slice(0, 2)
      const file = line.slice(3)
      if (prefix === '??') {
        untracked.push(file)
      } else {
        // X column (index) → staged; Y column (worktree) → unstaged.
        // A non-space char in X means there's a staged change;
        // a non-space char in Y means there's a worktree change.
        if (prefix[0] !== ' ' && prefix[0] !== '?') staged.push(file)
        if (prefix[1] !== ' ' && prefix[1] !== '?') unstaged.push(file)
      }
    }

    let stashCount = 0
    try {
      const stashList = (await run(cwd, ['stash', 'list'])).trim()
      stashCount = stashList ? stashList.split('\n').length : 0
    } catch (err) {
      if (isGitNotAnswered(err)) throw err
      /* no stash — leave 0 */
    }

    let recentCommits: LocalGitState['recentCommits'] = []
    try {
      const log = await run(cwd, ['log', '-5', '--format=%H|%s|%ct'])
      recentCommits = log
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((l) => {
          const [sha, subject, ct] = l.split('|')
          return { sha: sha.slice(0, 7), subject, at: Number(ct) * 1000 }
        })
    } catch (err) {
      if (isGitNotAnswered(err)) throw err
      /* no commits yet — leave empty */
    }

    const clean = filters !== null && staged.length + unstaged.length + untracked.length === 0
    const submodulesNotRead = clean && (await namesSubmodules(cwd, run))
    return {
      branch, ahead, behind, staged, unstaged, untracked, stashCount, recentCommits,
      ...(filters ? {} : { filesNotShown: true }), ...(submodulesNotRead ? { submodulesNotRead } : {}),
    }
  } catch (err) {
    if (isGitNotAnswered(err)) throw err
    return EMPTY
  }
}
