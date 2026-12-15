// The resume picker's list of worktrees, read the way the picker reads it
// (scripts/resume-picker.js), for the project-settings gate of a managed
// launch that runs the picker: pty-manager.ts gates each folder in the list
// before the launch starts (managedPickerLaunch, gatePickerSiblingDirs).
import { execFile } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { parseWorktreePaths } from './providers/claude/launch-line'
import { findOnWindowsPathAsync } from './windows-programs'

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
 */
export function pickerCandidateDirs(cwd: string, env: NodeJS.ProcessEnv = process.env): Promise<string[]> {
  const platform = os.platform()
  return pickerGitLookup(env, platform).then((git) => new Promise<string[]>((resolve) => {
    if (!git) { resolve([]); return }
    try {
      execFile(git, [...PICKER_GIT_WORKTREE_ARGS], { cwd, env: pickerGitEnv(env, platform), timeout: 5000, windowsHide: true, maxBuffer: 1 << 20, encoding: 'utf8' }, (err, stdout) => {
        if (err || !stdout) { resolve([]); return }
        resolve(parseWorktreePaths(String(stdout)).map((p) => path.resolve(p)))
      })
    } catch {
      resolve([])
    }
  }), () => [])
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
