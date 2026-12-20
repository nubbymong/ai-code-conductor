import { parseRepoUrl } from '../security/repo-url-parser'
import { withoutCurrentFolderLookup } from '../../windows-programs'
import type { FileThreads } from '../../file-thread'
import { GIT_OUTPUT_MAX_BYTES, GIT_RUN_LIMIT_MS, gitNotAnswered, runGitOnFileThread, type GitRunAnswer } from '../../git-on-file-thread'
import { forgetGitPath, keptGitPath, lookUpGit } from './git-found-once'
import { GitNotAnswered } from './git-not-answered'

export type RunGit = (cwd: string, args: string[]) => Promise<string>

/**
 * Attempts to derive the `owner/repo` slug for a local session's working
 * directory by reading `git remote get-url origin` and parsing the result
 * with the shared HTTPS/SSH validator. Non-github remotes and errors both
 * return null so callers can fall back to "no integration".
 */
export async function detectRepoFromCwd(
  cwd: string,
  run: RunGit,
): Promise<string | null> {
  try {
    const out = await run(cwd, ['remote', 'get-url', 'origin'])
    return parseRepoUrl(out)
  } catch {
    return null
  }
}

/** git's own switches on every run here: no pager, no fsmonitor and no
 *  signature display, whatever the repository's configuration says. */
export const GIT_RUN_PREFIX: readonly string[] = ['--no-pager', '-c', 'core.fsmonitor=false', '-c', 'log.showSignature=false']

/** What a run without git says (every caller reads an error as "no integration"). */
const NO_GIT = 'git was not found in a folder PATH names'

/** The environment as text: a variable with no value is not passed on, as in a child's environment. */
function textEnvironment(env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(env)) if (typeof v === 'string') out[k] = v
  return out
}

/** A run's answer as the callers have always had it: git's output, or an error they read as "git said no". */
function outcomeOf(answer: GitRunAnswer): string {
  if (answer.error === null) {
    if (answer.code !== 0) throw new Error(answer.stderr || `git exited ${answer.code}`)
    return answer.stdout.toString('utf8')
  }
  // git said nothing (the thread refused, failed or gave up, or git hit its time limit): nothing is known.
  if (gitNotAnswered(answer.error)) throw new GitNotAnswered(answer.error)
  // The errors of a start that failed keep their errno name: ENOENT is looked up again once (below).
  throw Object.assign(new Error(answer.error === 'ENOENT' ? 'spawn git ENOENT' : `git could not be run (${answer.error})`), { code: answer.error })
}

/**
 * Default local-git runner: git by its full path from PATH's absolute folders
 * (review-diff.ts findGit's rules, applied by git-found-once.ts: looked up
 * asynchronously, once per process and PATH, shared while in flight, and looked
 * up again when a start says ENOENT, once), started ON THE FILE THREAD (git-on-file-thread.ts,
 * job `git`, a lane of its own per drive of the working folder) with an argument list and no
 * shell, with GIT_RUN_PREFIX before the caller's arguments, and a limit of 30 s from its start.
 * Never on the main thread: a process is made on the thread that starts it, and one start of
 * git.exe held the window 14.1 s and 22.5 s on beta.41 (#826). When the thread refuses, fails or
 * does not answer, the run rejects as GitNotAnswered, and git is NOT started here instead: every caller
 * has an answer for "git said nothing". The same question asked while it is out joins it. On
 * Windows git also looks for the programs it starts by name only in PATH's folders. The project
 * folder is git's working directory only: git is never looked for there. No git: the run
 * rejects. `deps` is for the test; a runner given its own `isFile` keeps its own lookup, as it
 * always did.
 */
export function defaultGitRun(deps: {
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  isFile?: (p: string) => boolean | Promise<boolean>
  threads?: () => FileThreads
} = {}): RunGit {
  const env = deps.env ?? process.env
  const platform = deps.platform ?? process.platform
  const own = deps.isFile
  let ownGit: Promise<string | null> | undefined
  const pathNow = (): string | undefined => {
    const pathKey = Object.keys(env).find((k) => (platform === 'win32' ? k.toUpperCase() : k) === 'PATH')
    return pathKey ? env[pathKey] : undefined
  }
  const find = (): Promise<string | null> => {
    if (own) return (ownGit ??= lookUpGit(pathNow(), platform, own))
    return keptGitPath(pathNow(), platform)
  }
  const start = async (git: string, cwd: string, args: string[]): Promise<string> => outcomeOf(await runGitOnFileThread({
    program: git,
    args: [...GIT_RUN_PREFIX, ...args],
    cwd,
    timeoutMs: GIT_RUN_LIMIT_MS,
    maxBytes: GIT_OUTPUT_MAX_BYTES,
    env: textEnvironment(platform === 'win32' ? withoutCurrentFolderLookup(env) : env),
    ...(deps.threads ? { threads: deps.threads } : {}),
  }))
  return async (cwd, args) => {
    const git = await find()
    if (!git) throw new Error(NO_GIT)
    try {
      return await start(git, cwd, args)
    } catch (err) {
      // A start that says ENOENT may be a git that moved or went (or a working folder that is gone):
      // the kept path is dropped and looked up again, ONCE, and the start is made again only when
      // that found another git. Anything else is the run's answer.
      if (own || (err as NodeJS.ErrnoException)?.code !== 'ENOENT') throw err
      forgetGitPath(pathNow(), platform)
      const again = await find()
      if (!again || again === git) throw err
      return start(again, cwd, args)
    }
  }
}
