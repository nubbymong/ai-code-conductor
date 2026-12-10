/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, D4 and D5): the
 * install step of a restart on THIS computer. The provider package gives the
 * updater's argv (ProviderSetupOperations.update), for the install its
 * discovery resolved; this runs it, with no terminal and no shell, and says
 * how it ended in the machine's own words (shared/program-update.ts).
 *
 * - The argv runs as it is (execFile): argv[0] is the program, every other
 *   element one whole argument, so a version or a path in it is never read
 *   by a shell. Its standard input is closed at once: an updater that asks a
 *   question gets no answer and ends.
 * - The program is named by its full path. On macOS and Linux the provider
 *   names it so (the npm of the very prefix the program is installed in, or
 *   its brew), and its own folder comes first on PATH, so the `node` an npm
 *   starts by name is the one beside it. On Windows a bare name (npm.cmd) is
 *   looked for only in the folders PATH names in full, an .exe before a
 *   .cmd as Windows tries them, never in the current folder (the Feature
 *   Guide's promise, findOnWindowsPathAsync), and the program starts by the
 *   app's reviewed route (windowsStartCommand): an .exe directly, a .cmd
 *   only through the system cmd.exe with every argument a plain one, and
 *   what it starts by name looked for in those folders only. Anything else
 *   is refused, and nothing starts.
 * - It is bounded (LOCAL_UPDATE_TIMEOUT_MS); past it the program's whole
 *   tree is ended. On Windows a .cmd runs under cmd.exe, and npm (node)
 *   under that, so ending cmd.exe alone would leave the install running,
 *   and a Retry would start a second one into the same folder: the system
 *   taskkill by its full path ends the tree by its pid (endWindowsTree). A
 *   taskkill that fails, or that ends nothing within TREE_END_GRACE_MS, is
 *   backed by ending the program itself, so the step always ends and the
 *   tab never reads Updating for good.
 *
 * This file imports nothing of Electron.
 */
import { execFile } from 'child_process'
import path from 'path'
import { lastSaidLine, updateFailureReason, UPDATE_FAILURE_WORDS, type ProgramUpdateResult } from '../shared/program-update'
import { findOnWindowsPathAsync, systemTool, windowsStartCommand } from './windows-programs'
import { windowsPathFolderIsFullyQualified } from './providers/windows-path-names'

/** How long an install step may run on this computer: a download is minutes. */
export const LOCAL_UPDATE_TIMEOUT_MS = 300_000
/** How long a started taskkill is given to end the step's tree before the
 *  program itself is ended. */
export const TREE_END_GRACE_MS = 10_000
/** The most of an updater's output kept. */
const OUTPUT_MAX = 1024 * 1024

/** A bare program name looked for in PATH's folders on Windows. */
const BARE_NAME_RE = /^[A-Za-z0-9._-]{1,64}$/

/** What starts the step: the program by its full path, its arguments,
 *  whether they are passed as they are (cmd.exe's one line), and the
 *  environment it starts with. */
export interface LocalUpdateCommand {
  file: string
  args: string[]
  verbatim?: true
  env: NodeJS.ProcessEnv
}

/** Finds a program by name in the folders PATH names in full (Windows). */
export type WindowsFind = (names: readonly string[], env: NodeJS.ProcessEnv) => Promise<string | null>

/** The command for `argv` on `platform`, or why it is refused. */
export async function localUpdateCommand(argv: readonly string[], platform: NodeJS.Platform, env: NodeJS.ProcessEnv = process.env, find: WindowsFind = (n, e) => findOnWindowsPathAsync(n, e)): Promise<LocalUpdateCommand | { refused: string }> {
  if (argv.length === 0 || argv.some((a) => typeof a !== 'string' || a === '' || /[\u0000\r\n]/.test(a))) return { refused: UPDATE_FAILURE_WORDS.refused }
  if (platform !== 'win32') {
    if (!path.posix.isAbsolute(argv[0])) return { refused: UPDATE_FAILURE_WORDS.notFound }
    const dir = path.posix.dirname(argv[0])
    const PATH = typeof env.PATH === 'string' && env.PATH ? `${dir}:${env.PATH}` : dir
    return { file: argv[0], args: argv.slice(1), env: { ...env, PATH } }
  }
  let program = argv[0]
  if (!windowsPathFolderIsFullyQualified(program)) {
    if (!BARE_NAME_RE.test(program)) return { refused: UPDATE_FAILURE_WORDS.refused }
    const base = program.replace(/\.(exe|com|cmd|bat)$/i, '')
    let found: string | null = null
    try { found = await find([`${base}.exe`, `${base}.cmd`], env) } catch { found = null }
    if (!found) return { refused: UPDATE_FAILURE_WORDS.notFound }
    program = found
  }
  const how = windowsStartCommand(program, argv.slice(1), env)
  if ('refused' in how) return { refused: UPDATE_FAILURE_WORDS.refused }
  return { file: how.file, args: how.args, env: how.env, ...(how.windowsVerbatimArguments ? { verbatim: true as const } : {}) }
}

/** How a started program ended. */
export interface LocalRunResult {
  code: number | null
  stdout: string
  stderr: string
  timedOut: boolean
  /** It did not start (no such program), in Node's words. */
  error?: string
}

export type LocalRun = (cmd: LocalUpdateCommand, timeoutMs: number) => Promise<LocalRunResult>

/** Ends a program's whole tree on Windows, by its pid: the system taskkill
 *  by its full path (/T /F). False when none could be started (no plain
 *  system folder to name it from): the caller then ends the program.
 *  `onFailed` is called when the taskkill that started did not succeed (it
 *  ended in an error, or ran past its bound): the caller ends the program. */
export type EndTree = (pid: number, onFailed: () => void) => boolean

export function endWindowsTree(pid: number, env: NodeJS.ProcessEnv = process.env, onFailed: () => void = () => {}): boolean {
  let taskkill: string
  try { taskkill = systemTool('taskkill.exe', env) } catch { return false }
  try {
    // Best effort: the run's own end says how it went; a taskkill that
    // failed leaves the program to be ended by the caller.
    execFile(taskkill, ['/pid', String(pid), '/T', '/F'], { windowsHide: true, timeout: 5000 }, (err) => { if (err) onFailed() })
    return true
  } catch {
    return false
  }
}

/** The real run: execFile, no shell, no window, input closed; past
 *  `timeoutMs` its whole tree ends (on Windows by `endTree`). */
export function makeRunLocal(platform: NodeJS.Platform = process.platform, endTree: EndTree = (pid, onFailed) => endWindowsTree(pid, process.env, onFailed), graceMs: number = TREE_END_GRACE_MS): LocalRun {
  return (cmd, timeoutMs) => new Promise((resolve) => {
    let child: ReturnType<typeof execFile> | undefined
    let timedOut = false
    let ended = false
    let bound: ReturnType<typeof setTimeout> | undefined
    try {
      child = execFile(cmd.file, cmd.args, { maxBuffer: OUTPUT_MAX, windowsHide: true, env: cmd.env, ...(cmd.verbatim ? { windowsVerbatimArguments: true } : {}) }, (err, stdout, stderr) => {
        ended = true
        if (bound !== undefined) clearTimeout(bound)
        const e = err as (NodeJS.ErrnoException & { killed?: boolean; code?: number | string }) | null
        const over = timedOut || (!!e && e.killed === true)
        const code = e ? (typeof e.code === 'number' ? e.code : null) : 0
        const notStarted = !over && !!e && typeof e.code === 'string'
        resolve({ code, stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), timedOut: over, ...(notStarted ? { error: `${e.code}: ${e.message}` } : {}) })
      })
    } catch (err) {
      resolve({ code: null, stdout: '', stderr: '', timedOut: false, error: (err as Error).message })
      return
    }
    const started = child
    const endProgram = () => { try { started.kill() } catch { /* it ended already */ } }
    bound = setTimeout(() => {
      timedOut = true
      const pid = started.pid
      if (platform === 'win32' && typeof pid === 'number' && endTree(pid, endProgram)) {
        // The taskkill started. If the step is still there after its grace
        // (the taskkill ended nothing), the program itself is ended. The
        // run's own end clears this timer.
        if (!ended) bound = setTimeout(endProgram, graceMs)
        return
      }
      endProgram()
    }, timeoutMs)
    try { started.stdin?.end() } catch { /* no input to close */ }
  })
}

export const runLocal: LocalRun = makeRunLocal()

/** Run the install step `argv` on this computer, and say how it ended. */
export async function runLocalUpdate(argv: readonly string[], platform: NodeJS.Platform, run: LocalRun = runLocal, timeoutMs: number = LOCAL_UPDATE_TIMEOUT_MS, env: NodeJS.ProcessEnv = process.env, find?: WindowsFind): Promise<ProgramUpdateResult> {
  const cmd = await localUpdateCommand(argv, platform, env, find)
  if ('refused' in cmd) return { ok: false, reason: cmd.refused, line: cmd.refused }
  let r: LocalRunResult
  try { r = await run(cmd, timeoutMs) } catch (err) { return { ok: false, reason: UPDATE_FAILURE_WORDS.noAnswer, line: lastSaidLine((err as Error).message) || UPDATE_FAILURE_WORDS.noAnswer } }
  if (r.timedOut) return { ok: false, reason: UPDATE_FAILURE_WORDS.timeout, line: lastSaidLine(r.stderr) || UPDATE_FAILURE_WORDS.timeout }
  if (r.error) return { ok: false, reason: updateFailureReason(r.error), line: lastSaidLine(r.error) }
  if (r.code === 0) return { ok: true }
  const said = `${r.stderr}\n${r.stdout}`
  return { ok: false, reason: updateFailureReason(said), line: lastSaidLine(r.stderr) || lastSaidLine(r.stdout) || `exit ${r.code ?? 'none'}` }
}
