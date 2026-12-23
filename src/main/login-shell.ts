import { execFile, spawn, type ChildProcess, type SpawnOptions } from 'child_process'
import { accessSync, constants as fsConstants, existsSync, statSync, promises as fsPromises } from 'fs'
import { homedir } from 'os'
import { posix as posixPath } from 'path'
import { systemTool } from './windows-programs'

/**
 * The login shell the CLI probes AND the local Claude session launch run
 * through on macOS/Linux, so `which claude` and the spawned session see the
 * PATH a user's shell profile builds (Homebrew, nvm, ~/.local/bin).
 *
 * `$SHELL` when the environment carries it. Without it the probes used to fall
 * back to `/bin/zsh` everywhere and the session launch to `/bin/bash`, so on a
 * Linux box without zsh the probe failed with ENOENT ("Claude CLI not found")
 * while the launch would have worked, and on one without bash the reverse
 * (final adversarial pass, 2.1.1). One rule for all of them: on macOS zsh, the
 * platform default since 10.15; elsewhere the first of bash, zsh, sh that
 * exists -- bash because it is the common Linux default and what the launch
 * always fell back to, zsh so a zsh-only box keeps working, `/bin/sh` because
 * every install has it. What PATH that shell builds is the user's profile's
 * business (a non-interactive `bash -l` reads ~/.profile, not ~/.bashrc). A
 * Claude session's launcher is always of the sh family (shFamilyLoginShell).
 * A login shell outside it is asked for the PATH it builds
 * (loginShellWithOwnPath, LOGIN_SHELL_PATH_COMMAND; written for fish and
 * PowerShell 7.3 or later): when it reports one, the launcher carries it;
 * when it reports none, the launcher's own login profile builds the PATH, as
 * for a sh-family user. The CLI checks ask the same question
 * (claude-cli-probe.ts), so the checks and the launch agree on what runs
 * either way.
 */
export function defaultLoginShell(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  exists: (path: string) => boolean = existsSync,
): string {
  if (env.SHELL) return env.SHELL
  if (platform === 'darwin') return '/bin/zsh'
  for (const candidate of ['/bin/bash', '/bin/zsh']) {
    if (exists(candidate)) return candidate
  }
  return '/bin/sh'
}

/** Windows PowerShell 5.1 below the system folder (systemTool): the shell a
 *  local session's PTY runs on Windows, and the one login-env.ts runs once
 *  to read what the user's profile changes in the environment. */
export const WINDOWS_POWERSHELL = 'WindowsPowerShell\\v1.0\\powershell.exe'

/** The shell a local session's PTY runs: Windows PowerShell on Windows, by its
 *  full path in the system folder (systemTool: it THROWS when SystemRoot is
 *  not a plain drive-absolute folder, so no session starts a shell by name);
 *  the login shell above elsewhere (defaultLoginShell, with the same
 *  environment and file test). */
export function localSessionShell(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  exists: (path: string) => boolean = existsSync,
): string {
  return platform === 'win32' ? systemTool(WINDOWS_POWERSHELL, env) : defaultLoginShell(env, platform, exists)
}

/** The sh family, by name: the shells Alt+V types an image path into off
 *  Windows (PR-level ADR-009 round 1, A1). */
const SH_FAMILY = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh'])

/** PR-level ADR-009 round 1 (A1): whether `shell` (a path or a name) is one of
 *  the sh family by its basename: sh, bash, zsh, dash, ksh, and no other. */
export function isShFamilyShell(shell: string): boolean {
  if (typeof shell !== 'string') return false
  const base = shell.split(/[\\/]/).pop() ?? ''
  return SH_FAMILY.has(base)
}

/** The login shell a Claude session's launcher runs off Windows. The app
 *  types that session's launch line, written for the sh family, into it, so
 *  the line is only ever read by a shell of that family: the login shell
 *  above when it is one (isShFamilyShell), otherwise the same fallback with
 *  `$SHELL` set aside (macOS `/bin/zsh`; elsewhere the first of `/bin/bash`,
 *  `/bin/zsh` that exists, then `/bin/sh`). The launcher ends with the
 *  session, so nobody types into it; a terminal tab keeps the user's own
 *  shell (localSessionShell). */
export function shFamilyLoginShell(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  exists: (path: string) => boolean = existsSync,
): string {
  const shell = defaultLoginShell(env, platform, exists)
  return isShFamilyShell(shell) ? shell : defaultLoginShell({ ...env, SHELL: '' }, platform, exists)
}

/** The markers around what a login shell reports (LOGIN_SHELL_PATH_COMMAND,
 *  loginShellFindCommand), and the one between a program and the PATH. */
const LOGIN_PATH_BEGIN = '__CCC_LOGIN_PATH_BEGIN__'
const LOGIN_PATH_NEXT = '__CCC_LOGIN_PATH_NEXT__'
const LOGIN_PATH_END = '__CCC_LOGIN_PATH_END__'

/** What a login shell outside the sh family runs to report the PATH it
 *  builds: `/bin/sh`, started by its full path, prints PATH between two
 *  markers. The login shell itself only reads its own profile and starts
 *  `/bin/sh` with the environment it built: one program by its full path and
 *  one single-quoted word, which fish and PowerShell 7.3 or later pass on as
 *  written. Any other login shell outside the sh family is asked the same
 *  way; one that reports no PATH leaves the launch and the CLI checks on the
 *  launcher's own login profile, together. */
export const LOGIN_SHELL_PATH_COMMAND = `/bin/sh -c 'printf "%s%s%s" ${LOGIN_PATH_BEGIN} "$PATH" ${LOGIN_PATH_END}'`

/** A plain program name (no separator, not `.` or `..`). */
function plainProgramName(name: string): boolean {
  return typeof name === 'string' && name !== '' && name !== '.' && name !== '..' && !name.includes('/') && !name.includes('\0')
}

/** A PATH value with only its absolute entries (`/...`), or null when none is. */
export function absolutePosixPathEntries(value: string): string | null {
  const kept = value.split(':').filter((p) => p.startsWith('/'))
  return kept.length ? kept.join(':') : null
}

/** The text between the markers in a login shell's output, or null: a profile
 *  may print before or after it, so only what lies between the LAST opening
 *  marker and the first closing marker after it is read. */
function betweenMarkers(out: string): string | null {
  const open = out.lastIndexOf(LOGIN_PATH_BEGIN)
  if (open < 0) return null
  const start = open + LOGIN_PATH_BEGIN.length
  const end = out.indexOf(LOGIN_PATH_END, start)
  return end < 0 ? null : out.slice(start, end)
}

/** A PATH as a login shell printed it: its absolute entries, or null. */
function printedPath(value: string): string | null {
  return !value || /[\r\n\0]/.test(value) ? null : absolutePosixPathEntries(value)
}

/** The PATH between the markers in a login shell's output (betweenMarkers),
 *  with only its absolute entries kept. Null when there is no such text. */
export function extractLoginShellPath(out: string): string | null {
  const value = betweenMarkers(out)
  return value === null ? null : printedPath(value)
}

/** What a sh-family login shell runs to say where `program` is and which PATH
 *  it looked in: `command -v`'s answer and then the PATH, between the
 *  markers; it ends with `command -v`'s status, so a plain "not found" stays
 *  one, set by a subshell's `exit`: an `exit` in the login shell itself runs
 *  the user's ~/.bash_logout. `if` keeps a profile's `set -e` from ending the
 *  shell before it has printed. */
export function loginShellFindCommand(program: string): string {
  if (!/^[A-Za-z0-9._-]+$/.test(program) || !plainProgramName(program)) throw new Error('loginShellFindCommand: not a plain program name')
  return `if p=$(command -v ${program}); then s=0; else s=$?; fi; printf '%s%s%s%s%s' ${LOGIN_PATH_BEGIN} "$p" ${LOGIN_PATH_NEXT} "$PATH" ${LOGIN_PATH_END}; (exit $s)`
}

/** What loginShellFindCommand printed, read between the markers only: what
 *  `command -v` found (empty for nothing) and the PATH's absolute entries
 *  (null when it has none). Null when the output holds no such answer. */
export function readLoginShellFind(out: string): { found: string; path: string | null } | null {
  const body = betweenMarkers(out)
  const mid = body === null ? -1 : body.lastIndexOf(LOGIN_PATH_NEXT)
  if (body === null || mid < 0) return null
  return { found: body.slice(0, mid), path: printedPath(body.slice(mid + LOGIN_PATH_NEXT.length)) }
}

/** The last PATH a login shell gave, absolute folders only, kept for the
 *  programs the app starts (keepLoginShellPath). `own`: from the user's own
 *  login shell, not from the launcher's. */
let keptPath: { path: string; own: boolean } | null = null

/** Keep `value`, a PATH a login shell gave: a newer answer replaces the kept
 *  one, and no PATH never does. `own` false for the launcher's sh-family shell
 *  of a fish or PowerShell user: it never replaces what the user's own shell
 *  gave. */
export function keepLoginShellPath(value: string | null, own = true): void {
  const path = value === null ? null : absolutePosixPathEntries(value)
  if (path && (own || !keptPath?.own)) keptPath = { path, own }
}

export function keptLoginShellPath(): string | null {
  return keptPath?.path ?? null
}

/** Test seam: forget the kept PATH. */
export function _resetKeptLoginShellPathForTest(): void {
  keptPath = null
}

/** `env` with folders added to a POSIX PATH, none twice: `first` ahead of its
 *  own, `after` behind them, its own order unchanged. `env` itself when
 *  nothing is added, and when it has no PATH or an empty one (the program's
 *  default PATH would be lost, and an empty entry means the run's folder). */
export function withPathFolders(env: Record<string, string>, first: readonly string[], after: readonly string[] = []): Record<string, string> {
  const current = env.PATH
  if (!current) return env
  const have = new Set(current.split(':'))
  const take = (folders: readonly string[]): string[] => folders.filter((f) => !have.has(f) && !!have.add(f))
  const ahead = take(first)
  const behind = take(after)
  if (!ahead.length && !behind.length) return env
  return { ...env, PATH: [...ahead, current, ...behind].join(':') }
}

/** macOS and Linux: `env` with the folders of the kept login shell's PATH
 *  that it lacks, after its own (withPathFolders). For the programs the app
 *  starts itself, which were given the app's own PATH: an app opened from the
 *  Dock has none of Homebrew, npm, a node manager. */
export function withLoginShellFolders(env: Record<string, string>): Record<string, string> {
  return withPathFolders(env, [], keptLoginShellPath()?.split(':') ?? [])
}

/** The login shell asked for the PATH a Claude session's launcher carries
 *  (when it reports one): the user's own (defaultLoginShell) when it is NOT
 *  of the sh family -- the case where the launcher is another shell
 *  (shFamilyLoginShell) -- else null: a sh-family user's launcher is their
 *  own shell, which builds its own PATH. */
export function loginShellWithOwnPath(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  exists: (path: string) => boolean = existsSync,
): string | null {
  if (platform === 'win32') return null
  const shell = defaultLoginShell(env, platform, exists)
  return isShFamilyShell(shell) ? null : shell
}

/** How one question is put to `shell`, a login shell: the shell itself is
 *  the program that is started, by its name as it is written, with an
 *  argument list (`-l`, `-c` and `command` as one argument), in the home
 *  folder, with `env` as its whole environment. It is started directly (no
 *  shell parses `shell`). One form for every question the app asks a login
 *  shell this way (the PATH it builds, here; where a program is, in the
 *  providers). `interactive` adds `-i` (`-l -i -c`): the shell then also
 *  reads what an interactive shell reads (.bashrc past its interactive
 *  guard, .zshrc), as a Claude session's launcher does in its terminal. */
export function loginShellRun(shell: string, command: string, env: NodeJS.ProcessEnv, interactive = false): { file: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv } {
  return { file: shell, args: interactive ? ['-l', '-i', '-c', command] : ['-l', '-c', command], cwd: homedir(), env }
}

/** The most output an own-session question keeps (execFile's own default
 *  bound); past it the shell is stopped and the answer read from what was
 *  kept. */
export const LOGIN_SHELL_MAX_OUTPUT = 1024 * 1024

export type LoginShellExecOptions = { cwd: string; env: NodeJS.ProcessEnv; encoding: 'utf8'; timeout: number; windowsHide: boolean; killSignal?: NodeJS.Signals }
/** execFile's form, as execInOwnSession has it too. */
export type LoginShellExec = (
  file: string,
  args: string[],
  opts: LoginShellExecOptions,
  cb: (err: Error | null, stdout: string) => void,
) => Pick<ChildProcess, 'kill'> | undefined

/** What execInOwnSession starts and signals with (seams for the tests). */
export interface OwnSessionDeps {
  spawn: (file: string, args: string[], opts: SpawnOptions) => ChildProcess
  /** A signal to every process in the process group `pgid`. */
  killGroup: (pgid: number, signal: NodeJS.Signals) => void
}

const OWN_SESSION_DEPS: OwnSessionDeps = {
  spawn: (file, args, opts) => spawn(file, args, opts),
  killGroup: (pgid, signal) => { process.kill(-pgid, signal) },
}

/**
 * execFile's form for an interactive question, with the shell started in
 * a session of its own (spawn's `detached`: setsid), so it has no
 * controlling terminal. An interactive bash or zsh takes the terminal it
 * finds for job control (/dev/tty, when its output is not one): as a child
 * of an app started from a terminal, it would make itself that terminal's
 * foreground, and bash, when the app is a background job there, stops its
 * whole process group, the app with it, with SIGTTIN. With no terminal to
 * find it runs without job control. Its stdin reads nothing (a profile that
 * asks for input reads its end at once), and its error output is not kept.
 * Like execFile: the output whatever the exit status, an error with it when
 * the shell did not end by itself; at `opts.timeout`, or past
 * LOGIN_SHELL_MAX_OUTPUT, the output is closed and the shell's process group
 * (the shell and what it started there) gets `opts.killSignal` (SIGTERM when
 * none is given). The kill it returns signals that group too, and nothing
 * once the shell has ended, so a pid freed by its end is never signalled. A
 * group is only ever a pid above 1; without one the shell itself is signalled.
 */
export function execInOwnSession(
  file: string,
  args: string[],
  opts: LoginShellExecOptions,
  cb: (err: Error | null, stdout: string) => void,
  deps: OwnSessionDeps = OWN_SESSION_DEPS,
): Pick<ChildProcess, 'kill'> {
  const child = deps.spawn(file, args, { cwd: opts.cwd, env: opts.env, detached: true, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: opts.windowsHide })
  let out = ''
  let exited = false
  let done = false
  let failure: Error | null = null
  const stop = (signal: NodeJS.Signals): boolean => {
    child.stdout?.destroy()
    if (exited) return false
    const pid = child.pid
    if (typeof pid === 'number' && Number.isInteger(pid) && pid > 1) {
      try { deps.killGroup(pid, signal); return true } catch { /* the group is gone */ }
    }
    try { return child.kill(signal) } catch { return false }
  }
  const end = opts.killSignal ?? 'SIGTERM'
  const timer = setTimeout(() => {
    failure ??= new Error('the login shell did not answer in time')
    stop(end)
  }, opts.timeout)
  const finish = (err: Error | null): void => {
    if (done) return
    done = true
    clearTimeout(timer)
    cb(err ?? failure, out)
  }
  child.stdout?.setEncoding('utf8')
  child.stdout?.on('data', (chunk: string) => {
    if (out.length + chunk.length > LOGIN_SHELL_MAX_OUTPUT) {
      out += chunk.slice(0, LOGIN_SHELL_MAX_OUTPUT - out.length)
      failure ??= new Error('the login shell printed too much')
      stop(end)
      return
    }
    out += chunk
  })
  child.once('exit', () => { exited = true })
  child.once('error', (err: Error) => finish(err))
  child.once('close', () => finish(null))
  return { kill: (signal?: NodeJS.Signals | number) => stop(typeof signal === 'string' ? signal : 'SIGKILL') }
}

/** The longest a login shell outside the sh family is given to report the
 *  PATH it builds (loginShellPathAsync, the launch's own question). */
export const LOGIN_SHELL_PATH_TIMEOUT_MS = 8000

/** What the PATH question got from a login shell: `path` its PATH; `none`
 *  an answer with no PATH in it (it exited with a status, or printed no PATH the
 *  app can read); `silent` no answer (stopped at the limit, killed, or it did
 *  not start). The same line the CLI check draws: an exit status is the shell's
 *  answer, a stop or a start that failed is not. */
export type LoginShellPathRead = { outcome: 'path'; path: string } | { outcome: 'none' } | { outcome: 'silent' }

/** The share of the limit an interactive fish is given before fish is asked
 *  again as a plain login shell. */
const FISH_INTERACTIVE_TIMEOUT_MS = 5000

/** One PATH question to `shell` (loginShellRun), ended with SIGKILL at its
 *  limit: a shell that ignores SIGTERM cannot hold the wait. An interactive
 *  one runs in a session of its own (execInOwnSession). Its input is ended. */
function askLoginShellPath(shell: string, env: NodeJS.ProcessEnv, interactive: boolean, timeoutMs: number): Promise<LoginShellPathRead> {
  const run = loginShellRun(shell, LOGIN_SHELL_PATH_COMMAND, env, interactive)
  const opts: LoginShellExecOptions = { cwd: run.cwd, env: run.env, encoding: 'utf8', timeout: timeoutMs, killSignal: 'SIGKILL', windowsHide: true }
  return new Promise((resolve) => {
    const answered = (err: Error | null, stdout: string): void => {
      if (err) {
        const e = err as { code?: unknown; killed?: unknown }
        resolve(typeof e.code === 'number' && e.killed !== true ? { outcome: 'none' } : { outcome: 'silent' })
        return
      }
      const path = extractLoginShellPath(String(stdout ?? ''))
      keepLoginShellPath(path)
      resolve(path === null ? { outcome: 'none' } : { outcome: 'path', path })
    }
    try {
      if (interactive) execInOwnSession(run.file, run.args, opts, answered)
      else execFile(run.file, run.args, opts, answered)?.stdin?.end()
    } catch {
      resolve({ outcome: 'silent' })
    }
  })
}

/** The PATH `shell` (a login shell outside the sh family) builds, asked off
 *  the event loop, within `timeoutMs` in all, with what the question got
 *  (LoginShellPathRead). fish is asked as an interactive login shell first,
 *  since much of what puts a folder on its PATH (nvm.fish among it) runs only
 *  there, and as a plain login shell only when that gave no PATH. Never
 *  rejects. */
export async function loginShellPathReadAsync(shell: string, env: NodeJS.ProcessEnv, timeoutMs = LOGIN_SHELL_PATH_TIMEOUT_MS): Promise<LoginShellPathRead> {
  if (posixPath.basename(shell) !== 'fish') return askLoginShellPath(shell, env, false, timeoutMs)
  const deadline = Date.now() + timeoutMs
  const first = await askLoginShellPath(shell, env, true, Math.min(FISH_INTERACTIVE_TIMEOUT_MS, timeoutMs))
  const left = deadline - Date.now()
  // Never a limit of 0: execFile reads it as none.
  return first.outcome === 'path' || left <= 0 ? first : askLoginShellPath(shell, env, false, left)
}

/** The PATH `shell` (a login shell outside the sh family) builds, asked off
 *  the event loop (at most `timeoutMs`); null when it did not answer or gave
 *  none (loginShellPathReadAsync tells the two apart). */
export async function loginShellPathAsync(shell: string, env: NodeJS.ProcessEnv, timeoutMs = LOGIN_SHELL_PATH_TIMEOUT_MS): Promise<string | null> {
  const read = await loginShellPathReadAsync(shell, env, timeoutMs)
  return read.outcome === 'path' ? read.path : null
}

/** A file this process's user may run: a regular file, and run access for
 *  this user (not only a run bit for someone). */
function runnableFileSync(p: string): boolean {
  try {
    if (!statSync(p).isFile()) return false
    accessSync(p, fsConstants.X_OK)
    return true
  } catch {
    return false
  }
}

async function runnableFileAsync(p: string): Promise<boolean> {
  try {
    if (!(await fsPromises.stat(p)).isFile()) return false
    await fsPromises.access(p, fsConstants.X_OK)
    return true
  } catch {
    return false
  }
}

/** The full path of `name` in the first of PATH's absolute folders that holds
 *  it as a file this user may run, in PATH's order (what `command -v`
 *  answers, without a shell); null when none does. Never a bare or relative
 *  name. */
export function findOnPosixPath(name: string, pathValue: string, runnable: (p: string) => boolean = runnableFileSync): string | null {
  if (!plainProgramName(name)) return null
  for (const dir of pathValue.split(':')) {
    if (!dir.startsWith('/')) continue
    const file = posixPath.join(dir, name)
    if (runnable(file)) return file
  }
  return null
}

/** findOnPosixPath, one stat at a time off the event loop. */
export async function findOnPosixPathAsync(name: string, pathValue: string, runnable: (p: string) => Promise<boolean> = runnableFileAsync): Promise<string | null> {
  if (!plainProgramName(name)) return null
  for (const dir of pathValue.split(':')) {
    if (!dir.startsWith('/')) continue
    const file = posixPath.join(dir, name)
    if (await runnable(file)) return file
  }
  return null
}
