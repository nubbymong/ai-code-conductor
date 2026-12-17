import { spawn } from 'node:child_process'
import { parseRepoUrl } from '../security/repo-url-parser'
import { withoutCurrentFolderLookup } from '../../windows-programs'
import { forgetGitPath, keptGitPath, lookUpGit } from './git-found-once'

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

/**
 * Default local-git runner: git by its full path from PATH's absolute folders
 * (review-diff.ts findGit's rules, applied by git-found-once.ts: looked up
 * asynchronously, once per process and PATH, shared while in flight, and looked
 * up again when a start says ENOENT, once), started with an argument list and
 * no shell, with GIT_RUN_PREFIX before the caller's arguments. On Windows git
 * also looks for the programs it starts by name only in PATH's folders. The
 * project folder is git's working directory only: git is never looked for
 * there. No git: the run rejects. `deps` is for the test; a runner given its own
 * `isFile` keeps its own lookup, as it always did.
 */
export function defaultGitRun(deps: {
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  isFile?: (p: string) => boolean | Promise<boolean>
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
  const start = (git: string, cwd: string, args: string[]): Promise<string> =>
    new Promise<string>((resolve, reject) => {
      const proc = spawn(git, [...GIT_RUN_PREFIX, ...args], {
        cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: false,
        env: platform === 'win32' ? withoutCurrentFolderLookup(env) : env,
      })
      let stdout = ''
      let stderr = ''
      proc.stdout.on('data', (c) => (stdout += c.toString()))
      proc.stderr.on('data', (c) => (stderr += c.toString()))
      proc.on('error', reject)
      proc.on('close', (code) => {
        if (code !== 0) reject(new Error(stderr || `git exited ${code}`))
        else resolve(stdout)
      })
    })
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
