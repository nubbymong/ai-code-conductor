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
 *   backed by ending the program itself. If the run's own end has still not
 *   come by the end of that grace, the run answers then, as timed out,
 *   saying its programs may still run (STEP_MAY_STILL_RUN): a run's own end
 *   waits for every output pipe to close, and npm's node.exe, which outlives
 *   cmd.exe, holds them. So the run always answers, and the tab never reads
 *   Updating for good, even when the step's programs run on.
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
 *  program itself is ended and the run answers; on macOS and Linux, how long
 *  the program's end is given before the run answers. */
export const TREE_END_GRACE_MS = 10_000
/** The line a run that answered before its programs ended says (Copy line):
 *  its time ran out, and they may still be running. */
export const STEP_MAY_STILL_RUN = 'Timed out; its programs may still be running'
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
  /** It ran past its time and the run answered before its own end came:
   *  the step's programs may still be running. */
  stillRunning?: true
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
 *  `timeoutMs` its whole tree ends (on Windows by `endTree`), and a grace
 *  after that the run answers whether or not its own end came. */
export function makeRunLocal(platform: NodeJS.Platform = process.platform, endTree: EndTree = (pid, onFailed) => endWindowsTree(pid, process.env, onFailed), graceMs: number = TREE_END_GRACE_MS): LocalRun {
  return (cmd, timeoutMs) => new Promise((resolve) => {
    let child: ReturnType<typeof execFile> | undefined
    let timedOut = false
    let settled = false
    let bound: ReturnType<typeof setTimeout> | undefined
    // The run answers once: by its own end, or by the grace.
    const settle = (r: LocalRunResult) => {
      if (settled) return
      settled = true
      if (bound !== undefined) clearTimeout(bound)
      resolve(r)
    }
    try {
      child = execFile(cmd.file, cmd.args, { maxBuffer: OUTPUT_MAX, windowsHide: true, env: cmd.env, ...(cmd.verbatim ? { windowsVerbatimArguments: true } : {}) }, (err, stdout, stderr) => {
        const e = err as (NodeJS.ErrnoException & { killed?: boolean; code?: number | string }) | null
        const over = timedOut || (!!e && e.killed === true)
        const code = e ? (typeof e.code === 'number' ? e.code : null) : 0
        const notStarted = !over && !!e && typeof e.code === 'string'
        settle({ code, stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), timedOut: over, ...(notStarted ? { error: `${e.code}: ${e.message}` } : {}) })
      })
    } catch (err) {
      settle({ code: null, stdout: '', stderr: '', timedOut: false, error: (err as Error).message })
      return
    }
    const started = child
    const endProgram = () => { try { started.kill() } catch { /* it ended already */ } }
    // Past the grace the run's own end has not come: its end waits for every
    // output pipe to close, and a program the step started (npm's node.exe
    // under cmd.exe) may hold them still. The run answers now, as timed out.
    const answerAnyway = () => settle({ code: null, stdout: '', stderr: '', timedOut: true, stillRunning: true })
    bound = setTimeout(() => {
      timedOut = true
      const pid = started.pid
      if (platform === 'win32' && typeof pid === 'number' && endTree(pid, endProgram)) {
        // The taskkill started. If the step is still there after its grace
        // (the taskkill ended nothing), the program itself is ended, and the
        // run answers. The run's own end clears this timer.
        if (!settled) bound = setTimeout(() => { endProgram(); answerAnyway() }, graceMs)
        return
      }
      endProgram()
      if (!settled) bound = setTimeout(answerAnyway, graceMs)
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
  if (r.timedOut) return { ok: false, reason: UPDATE_FAILURE_WORDS.timeout, line: r.stillRunning ? STEP_MAY_STILL_RUN : lastSaidLine(r.stderr) || UPDATE_FAILURE_WORDS.timeout }
  if (r.error) return { ok: false, reason: updateFailureReason(r.error), line: lastSaidLine(r.error) }
  if (r.code === 0) return { ok: true }
  const said = `${r.stderr}\n${r.stdout}`
  return { ok: false, reason: updateFailureReason(said), line: lastSaidLine(r.stderr) || lastSaidLine(r.stdout) || `exit ${r.code ?? 'none'}` }
}
