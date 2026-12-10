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
 * - One exception, Windows only: a command file (npm.cmd) runs only through
 *   cmd.exe, which reads its line. It is run as `cmd.exe /d /s /c "<line>"`
 *   only when every element of the argv is a plain token (letters, digits
 *   and `@ . _ / : = + -`, no space, no quote, none of cmd's own
 *   characters), so the line can say nothing the argv did not. Anything else
 *   is refused, and nothing starts.
 * - It is bounded (LOCAL_UPDATE_TIMEOUT_MS); past it the program is ended.
 *
 * This file imports nothing of Electron.
 */
import { execFile } from 'child_process'
import { lastSaidLine, updateFailureReason, UPDATE_FAILURE_WORDS, type ProgramUpdateResult } from '../shared/program-update'

/** How long an install step may run on this computer: a download is minutes. */
export const LOCAL_UPDATE_TIMEOUT_MS = 300_000
/** The most of an updater's output kept. */
const OUTPUT_MAX = 1024 * 1024

/** A token cmd.exe's line may carry: nothing it would read as its own. */
const PLAIN_TOKEN_RE = /^[A-Za-z0-9@._/:=+-]{1,200}$/

/** What starts the step: the program, its arguments, and whether the
 *  arguments are passed as they are (cmd.exe's one line). */
export interface LocalUpdateCommand {
  file: string
  args: string[]
  verbatim?: true
}

/** The command for `argv` on `platform`, or why it is refused. */
export function localUpdateCommand(argv: readonly string[], platform: NodeJS.Platform, env: Readonly<Record<string, string | undefined>> = process.env): LocalUpdateCommand | { refused: string } {
  if (argv.length === 0 || argv.some((a) => typeof a !== 'string' || a === '' || /[\u0000\r\n]/.test(a))) return { refused: UPDATE_FAILURE_WORDS.refused }
  if (platform === 'win32' && /\.(cmd|bat)$/i.test(argv[0])) {
    if (!argv.every((a) => PLAIN_TOKEN_RE.test(a))) return { refused: UPDATE_FAILURE_WORDS.refused }
    const root = typeof env.SystemRoot === 'string' && /^[A-Za-z]:\\[^"\r\n]*$/.test(env.SystemRoot) ? env.SystemRoot : 'C:\\Windows'
    return { file: `${root}\\System32\\cmd.exe`, args: ['/d', '/s', '/c', `"${argv.join(' ')}"`], verbatim: true }
  }
  return { file: argv[0], args: argv.slice(1) }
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

/** The real run: execFile, no shell, no window, input closed. */
export const runLocal: LocalRun = (cmd, timeoutMs) => new Promise((resolve) => {
  let child: ReturnType<typeof execFile> | undefined
  try {
    child = execFile(cmd.file, cmd.args, { timeout: timeoutMs, maxBuffer: OUTPUT_MAX, windowsHide: true, ...(cmd.verbatim ? { windowsVerbatimArguments: true } : {}) }, (err, stdout, stderr) => {
      const e = err as (NodeJS.ErrnoException & { killed?: boolean; code?: number | string }) | null
      const timedOut = !!e && e.killed === true
      const code = e ? (typeof e.code === 'number' ? e.code : null) : 0
      const notStarted = !!e && typeof e.code === 'string'
      resolve({ code, stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), timedOut, ...(notStarted ? { error: `${e.code}: ${e.message}` } : {}) })
    })
  } catch (err) {
    resolve({ code: null, stdout: '', stderr: '', timedOut: false, error: (err as Error).message })
    return
  }
  try { child.stdin?.end() } catch { /* no input to close */ }
})

/** Run the install step `argv` on this computer, and say how it ended. */
export async function runLocalUpdate(argv: readonly string[], platform: NodeJS.Platform, run: LocalRun = runLocal, timeoutMs: number = LOCAL_UPDATE_TIMEOUT_MS): Promise<ProgramUpdateResult> {
  const cmd = localUpdateCommand(argv, platform)
  if ('refused' in cmd) return { ok: false, reason: cmd.refused, line: cmd.refused }
  let r: LocalRunResult
  try { r = await run(cmd, timeoutMs) } catch (err) { return { ok: false, reason: UPDATE_FAILURE_WORDS.noAnswer, line: lastSaidLine((err as Error).message) || UPDATE_FAILURE_WORDS.noAnswer } }
  if (r.timedOut) return { ok: false, reason: UPDATE_FAILURE_WORDS.timeout, line: lastSaidLine(r.stderr) || UPDATE_FAILURE_WORDS.timeout }
  if (r.error) return { ok: false, reason: updateFailureReason(r.error), line: lastSaidLine(r.error) }
  if (r.code === 0) return { ok: true }
  const said = `${r.stderr}\n${r.stdout}`
  return { ok: false, reason: updateFailureReason(said), line: lastSaidLine(r.stderr) || lastSaidLine(r.stdout) || `exit ${r.code ?? 'none'}` }
}
