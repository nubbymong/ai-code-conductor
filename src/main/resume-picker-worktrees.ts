// The resume picker's list of worktrees, read the way the picker reads it
// (scripts/resume-picker.js), for the project-settings gate of a managed
// launch that runs the picker: each folder in the list is gated before the
// launch starts (start-preparation.ts projectCheckHold, gatePickerSiblingDirs).
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { findOnWindowsPathAsync } from './windows-programs'
import { textEnvironment, type FileThreads } from './file-thread'
import { runGitOnFileThread } from './git-on-file-thread'

/**
 * The worktree paths in `git worktree list --porcelain` output, in order.
 * Mirrors the parser in scripts/resume-picker.js, which builds the picker's
 * candidate list from the same command: the directories the picker may
 * relaunch the CLI in are exactly these, and the project-settings gate must
 * gate every one of them before a managed picker launch (adversarial final
 * pass, MAJOR). Tolerant of CRLF and of a missing trailing blank line.
 */
export function parseWorktreePaths(porcelainText: string): string[] {
  const out: string[] = []
  for (const rawLine of String(porcelainText ?? '').split('\n')) {
    const line = rawLine.replace(/\r$/, '')
    if (line.startsWith('worktree ')) {
      const p = line.slice('worktree '.length).trim()
      if (p) out.push(p)
    }
  }
  return out
}

/** The picker's own limit on its worktree list: for the WHOLE wait, queue behind other gits included, because a
 *  session's launch waits for it. */
export const PICKER_LIST_WAIT_MS = 5000
/** The most its output may be (the picker's own maxBuffer). */
const PICKER_LIST_MAX_BYTES = 1 << 20

/**
 * The directories the resume PICKER may relaunch the CLI in: every worktree of
 * the repository at `cwd`, as `git worktree list --porcelain` reports them
 * from that directory -- which is the list scripts/resume-picker.js builds its
 * candidates from, and where it `spawnSync`s the CLI with `cwd` set to the
 * chosen conversation's worktree. The two in-process directory asserts fire
 * before the PTY exists and cannot see a retarget made by a grandchild, so a
 * managed picker launch gated only the configured directory while the CLI
 * could run in any sibling worktree, reading that worktree's own settings
 * files (adversarial final pass, MAJOR). Every candidate is gated up front,
 * each on its own (gatePickerSiblingDirs), and the set of
 * CLEAN ones with a folder there when they are gated travels to the picker in
 * CCC_GATED_DIRS with the launch's own folders: the configured folder, and the
 * resume target's only when a folder is there once the gate has answered (a
 * path with no folder is clean to the gate, which reads nothing there). The
 * picker refuses a retarget into a folder it does not find to be one of them
 * (isGatedDir: one real path on disk, or one spelling where it does not take
 * the disk's answer), so a worktree that refused, could not be checked, had no
 * folder when it was gated or appeared between the two enumerations is refused
 * rather than run unchecked, unless it is a folder of the set under another
 * spelling or through a link, which runs as that folder. Fail-safe like the
 * picker's own enumeration: no git, no repository, or a timeout yields no
 * extra directories, and the picker then degrades to its single-candidate
 * behaviour in the configured directory, which is gated.
 *
 * git runs the way the picker runs it, so the two lists are the same list:
 * by its full path from a folder PATH names (pickerGitPath), never by a bare
 * name; with the picker's arguments (no pager, no file-system monitor hook
 * from the repository's settings); under `env` (the launch's: an Ask
 * Conductor launch's carries its git ceiling), on Windows with
 * NoDefaultCurrentDirectoryInExePath=1 in one spelling, so nothing git starts
 * by name comes from the project folder. The project folder is git's working
 * folder only.
 *
 * git is started on the FILE THREAD (git-on-file-thread.ts, 2.1.3-beta.42, #826), never here:
 * one start of git.exe held the window 14.1 s and 22.5 s on beta.41, and this runs before a
 * session's launch, which waits for it. The 5 s are for the whole wait, the queue behind other
 * gits on that drive included (a git that is held holds the list, never the window). A thread
 * that refuses, fails or does not answer is no list, exactly as a git that fails is, and git is
 * not started here instead. `threads` is for the test.
 */
export function pickerCandidateDirs(cwd: string, env: NodeJS.ProcessEnv = process.env, threads?: () => FileThreads): Promise<string[]> {
  const platform = os.platform()
  return pickerGitLookup(env, platform).then(async (git) => {
    if (!git) return []
    try {
      const run = await runGitOnFileThread({
        program: git,
        args: [...PICKER_GIT_WORKTREE_ARGS],
        cwd,
        timeoutMs: PICKER_LIST_WAIT_MS,
        maxBytes: PICKER_LIST_MAX_BYTES,
        within: PICKER_LIST_WAIT_MS,
        env: textEnvironment(pickerGitEnv(env, platform)),
        ...(threads ? { threads } : {}),
      })
      // An exit that is not 0, no output, and a run that did not end on its own (a thread that did not
      // answer, a git that hit its limit or its bound) are no list.
      if (run.error !== null || run.code !== 0 || run.stdout.length === 0) return []
      return parseWorktreePaths(run.stdout.toString('utf8')).map((p) => path.resolve(p))
    } catch {
      return []
    }
  }, () => [])
}

/** git's arguments for the picker's worktree list: the picker's own
 *  (scripts/resume-picker.js GIT_WORKTREE_ARGS). */
const PICKER_GIT_WORKTREE_ARGS: readonly string[] = Object.freeze(['--no-pager', '-c', 'core.fsmonitor=false', 'worktree', 'list', '--porcelain'])

/** Off Windows a program is a file the user may run, as the system's own
 *  lookup requires (resume-picker.js isRunnableOnDisk): a file without that
 *  permission is passed over. */
async function isRunnableFileAsync(p: string): Promise<boolean> {
  if (!(await fs.promises.stat(p)).isFile()) return false
  await fs.promises.access(p, fs.constants.X_OK)
  return true
}

/**
 * The git the resume picker runs, by the picker's own rule
 * (scripts/resume-picker.js findOnPath): its full path in the first folder
 * PATH names that holds it, never a bare name. On Windows only a fully
 * qualified folder with no unexpanded `%` (windowsPathFolders, the same rule
 * the picker mirrors); elsewhere only an absolute folder, and only a file the
 * user may run. null when none holds it (no extra directories, as before).
 * `isFile` is for tests.
 */
export async function pickerGitPath(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, isFile?: (p: string) => Promise<boolean>): Promise<string | null> {
  if (platform === 'win32') return isFile ? findOnWindowsPathAsync(['git.exe'], env, isFile) : findOnWindowsPathAsync(['git.exe'], env)
  const test = isFile ?? isRunnableFileAsync
  for (const dir of (typeof env.PATH === 'string' ? env.PATH : '').split(':').filter((d) => d.startsWith('/'))) {
    const candidate = path.posix.join(dir, 'git')
    try { if (await test(candidate)) return candidate } catch { /* not there, or not reachable */ }
  }
  return null
}

let pickerGitLookup: (env: NodeJS.ProcessEnv, platform: NodeJS.Platform) => Promise<string | null> = (env, platform) => pickerGitPath(env, platform)
/** Test-only: answer the picker's git lookup (null restores the real one). */
export function _setPickerGitLookupForTest(lookup: ((env: NodeJS.ProcessEnv, platform: NodeJS.Platform) => Promise<string | null>) | null): void {
  pickerGitLookup = lookup ?? ((env, platform) => pickerGitPath(env, platform))
}

/** `env` with `name` = `value`, every other spelling of it removed first on
 *  Windows (names are case-insensitive there and a child reads the first
 *  match). `env` itself is not changed. */
function withOwnedVariable(env: NodeJS.ProcessEnv, name: string, value: string, platform: NodeJS.Platform): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {}
  for (const k of Object.keys(env)) {
    if (platform === 'win32' ? k.toUpperCase() === name.toUpperCase() : k === name) continue
    out[k] = env[k]
  }
  out[name] = value
  return out
}

/** The environment the picker's git runs under: `env`, on Windows with
 *  NoDefaultCurrentDirectoryInExePath=1 (resume-picker.js
 *  withoutCurrentFolderLookup). */
function pickerGitEnv(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): NodeJS.ProcessEnv {
  return platform === 'win32' ? withOwnedVariable(env, 'NoDefaultCurrentDirectoryInExePath', '1', platform) : { ...env }
}
