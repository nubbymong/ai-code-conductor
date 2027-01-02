// claude-headless.ts — Reusable headless `claude` process spawner.
// Used by insights-runner and the Sentinel AI analysis runner.
import { spawn, spawnSync, type SpawnOptions } from 'child_process'
import * as path from 'path'
import { systemTool, windowsStartCommand } from './windows-programs'
import { CLAUDE_NOT_IN_LOGIN_FOLDERS, CLAUDE_NOT_ON_PATH, claudeProgramOffWindows, claudeRunEnvOffWindows, findClaudeOnWindowsAsync, recentClaudeOnWindows, withClaudeFolderOnPath } from './claude-cli-probe'
import { StringDecoder } from 'string_decoder'
import { logInfo, logError } from './debug-logger'
import { optionNames } from './log-clean'
import { withAccountHome } from './providers/account-start'
import { launchRefusalText } from './launch-refusal'
import { gateManagedLaunch, peekGateVerdict } from './managed-launch-diagnostics'
import type { ProjectGateResult } from '../shared/providers'
import { acquireProfileConsumer, pendingProfileRefresh } from './profile-consumers'
import { noteRunEnded } from './usage/run-ended'
import { profileIdFromHome } from './profile-id'
import { warmFirstStart } from './first-start-warmup'
import { quitHold } from './quit-hold'
import { claudeVersionRunEnv } from './providers/review-support'

/** Grace added to a run's kill timeout for its consumer ref's leak bound: the
 *  spawner kills at `timeoutMs` and settles right after, so a ref that outlives
 *  this could only be one whose release never ran. */
export const HEADLESS_CONSUMER_GRACE_MS = 60_000

// On Windows a run can be `cmd.exe -> claude.cmd -> node` (an npm install) or a
// claude.exe with children of its own, so proc.kill() could end only the first
// process and orphan the rest (it keeps running and a retry / next launch
// spawns yet another). taskkill /T /F, by its full path in the system folder,
// tears down the whole tree by pid -- same pattern as vision-manager /
// cloud-agent teardown; with no plain system folder to name it from, or a
// taskkill that could not start or did not finish in time, the process itself
// is ended. POSIX keeps proc.kill().
function killHeadlessTree(proc: ReturnType<typeof spawn>): void {
  try {
    if (process.platform === 'win32' && proc.pid) {
      let taskkill: string | null = null
      try { taskkill = systemTool('taskkill.exe') } catch { /* no plain system folder */ }
      if (taskkill) {
        const r = spawnSync(taskkill, ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true, timeout: 5000, stdio: 'ignore' })
        if (!r.error) return
      }
    }
    proc.kill()
  } catch {
    // process may have already exited
  }
}

// The arguments a headless run takes are plain words, checked here, where the
// run is started, on every system. An npm claude.cmd on Windows runs through
// cmd.exe, which reads an unquoted space or metacharacter as its own syntax, and
// a command line drops an empty argument, so the next flag would take its place.
// The set below is both systems' shell metacharacters (`#` starts a comment in
// sh, `[` and `]` open a glob, `%` is read by cmd.exe), so a list passes on
// every system or on none. An argument outside it is a programming error: pass
// the value on stdin instead (#385).
const UNSAFE_ARGV = /[\s&|^<>%$`;()*?~'"\\#[\]]/

/** Throws on an argv element the shell would re-parse or silently drop. */
export function assertSafeArgv(args: string[]): void {
  for (const arg of args) {
    if (arg.length === 0) {
      throw new Error('[claude-headless] empty argv element: a command line would drop it and shift every later flag')
    }
    if (UNSAFE_ARGV.test(arg)) {
      throw new Error(
        `[claude-headless] unsafe argv element ${JSON.stringify(arg)}: a shell would read it as its own syntax. ` +
        'Pass the value on stdin.'
      )
    }
  }
}

/** P3.9 round 2: a run's own working folder and environment switches.
 *  `cwd` must be absolute (default: this process's own folder, as before).
 *  `env` adds only Claude Code's own switches (CLAUDE_CODE_*, plain values):
 *  set after the account's environment, so they hold for this run. */
export interface HeadlessSpawnOptions {
  cwd?: string
  env?: Readonly<Record<string, string>>
  /** P3.9 round 3: network settings (proxies, certificates) from the
   *  account's settings file, for a run that loads no settings file. Upper-
   *  case names; values with no NUL, CR or LF, at most 4096 characters. Set
   *  after the account's environment and before `env`. */
  transportEnv?: Readonly<Record<string, string>>
  /** PR 4 (owner answers review): the run's stdout, each chunk as it
   *  arrives, for a caller that reads the stream while the run goes on
   *  (Sentinel's analysis). The result still carries the whole stdout; a
   *  callback that throws never breaks the run. */
  onStdout?: (chunk: string) => void
}

const HEADLESS_ENV_NAME = /^CLAUDE_CODE_[A-Z0-9_]+$/
const HEADLESS_ENV_VALUE = /^[A-Za-z0-9._-]{0,64}$/
const TRANSPORT_ENV_NAME = /^[A-Z][A-Z0-9_]{0,63}$/

/** Throws on options a headless run never takes (a programming error, as
 *  assertSafeArgv's are): a relative folder, or a variable that is not one
 *  of Claude Code's own switches with a plain value. */
export function assertHeadlessOptions(opts: HeadlessSpawnOptions): void {
  if (opts.cwd !== undefined && (typeof opts.cwd !== 'string' || !path.isAbsolute(opts.cwd))) {
    throw new Error('[claude-headless] the working folder must be an absolute path')
  }
  for (const [k, v] of Object.entries(opts.env ?? {})) {
    if (!HEADLESS_ENV_NAME.test(k) || typeof v !== 'string' || !HEADLESS_ENV_VALUE.test(v)) {
      throw new Error(`[claude-headless] environment variable ${JSON.stringify(k)} is not one a headless run takes`)
    }
  }
  for (const [k, v] of Object.entries(opts.transportEnv ?? {})) {
    if (!TRANSPORT_ENV_NAME.test(k) || typeof v !== 'string' || v.length > 4096 || /[\0\r\n]/.test(v)) {
      throw new Error(`[claude-headless] transport variable ${JSON.stringify(k)} is not one a headless run takes`)
    }
  }
  if (opts.onStdout !== undefined && typeof opts.onStdout !== 'function') {
    throw new Error('[claude-headless] the stdout callback must be a function')
  }
}

export { withClaudeFolderOnPath, _setProbeWaitForTest } from './claude-cli-probe'

/**
 * Spawn Claude Code as a headless child process, by its full path, with no
 * shell: on Windows the one found in PATH's folders (an npm claude.cmd through
 * the system cmd.exe); elsewhere the one claudeProgramOffWindows names, with
 * the run's environment from claudeRunEnvOffWindows. Returns stdout/stderr and
 * the exit code.
 *
 * Throws synchronously on an unsafe argv (see assertSafeArgv) — that is a
 * programming error, not a runtime condition, so it fails loudly in dev and in
 * tests rather than resolving with a code the caller might shrug off.
 *
 * @param args        CLI arguments passed to `claude`
 * @param timeoutMs   Kill and resolve with code 1 after this many ms (default 10 min)
 * @param stdinData   Optional data to pipe into stdin
 * @param home        Per-account fake HOME injected via withAccountHome; null = default
 * @param opts        The run's own working folder and Claude Code switches (see HeadlessSpawnOptions)
 */
export function spawnClaudeHeadless(
  args: string[],
  timeoutMs = 600000,
  stdinData?: string,
  home: string | null = null,
  signal?: AbortSignal,
  opts: HeadlessSpawnOptions = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  assertSafeArgv(args)
  assertHeadlessOptions(opts)
  // #48/#49: a headless run under a profile home is a credential consumer like
  // any session, and this is the ONE place every such run passes through
  // (insights KPI extraction, the cross-account synthesis, Sentinel analysis).
  // Two things follow. If the usage page is mid-rotation for THIS profile, the
  // run waits for the new lineage to land before it spawns -- a CLI that read
  // the old file would redeem the same single-use refresh token later and log
  // the account out. And for the run's whole life the profile reads as in-use,
  // so the usage refresh and the account delete defer to it. The ref is bounded
  // by the run's own kill timeout plus a grace: the only way it outlives that is
  // a release that never ran, which is a leak, and leaks are swept.
  //
  // The spawn stays SYNCHRONOUS when nothing is pending (the common case, and
  // what the timeout tests drive); it defers only behind a real in-flight
  // refresh for this profile, and on Windows behind a PATH walk with no
  // recent answer, and behind the first-start warm-up of a claude.exe started
  // directly (spawnNow; ADR-025), and off Windows behind the lookup of Claude
  // Code (spawnNow).
  //
  // The hold is taken BEFORE the wait (adversarial pass on #598): it is what
  // stops a new rotation from starting, and acquiring only after the in-flight
  // one settled left a microtask in which a fresh refresh could begin and
  // rotate the token this run is about to read. The wait itself is bounded by
  // the refresh's own socket timeout, well inside the ref's grace. The lookup
  // of Claude Code off Windows has a bound of its own (claude-cli-probe.ts
  // PROBE_WAIT_MS, which says why it keeps the whole start inside the ref's
  // grace too), and an abort ends it at once.
  //
  // The project gate rides the same rule. The run inherits this process's
  // working directory, whose own settings files are gated like any other; a
  // recent verdict is read synchronously, and only a miss (the first run, or
  // one after the reuse window) defers the spawn behind the gate -- the same
  // deferral shape as the refresh wait, for the same single-subprocess reason.
  const profileId = profileIdFromHome(home)
  const cwd = opts.cwd ?? process.cwd()
  const extraEnv = { ...(opts.transportEnv ?? {}), ...(opts.env ?? {}) }
  const release = profileId ? acquireProfileConsumer(profileId, { maxAgeMs: timeoutMs + HEADLESS_CONSUMER_GRACE_MS }) : null
  const pending = profileId ? pendingProfileRefresh(profileId) : null
  const cachedGate = profileId ? peekGateVerdict(cwd) : null
  const p = pending || (profileId && cachedGate === undefined)
    ? Promise.resolve(pending).then(() => cachedGate ?? gateManagedLaunch(cwd)).then((gate) => spawnNow(args, timeoutMs, stdinData, home, signal, cwd, gate, extraEnv, opts.onStdout))
    : spawnNow(args, timeoutMs, stdinData, home, signal, cwd, cachedGate ?? null, extraEnv, opts.onStdout)
  if (release) p.then(release, release)
  // A run that sent a prompt used the account's allowance (a version check did not): said once it ends (#904).
  if (profileId && (stdinData !== undefined || args.includes('-p') || args.includes('--print'))) {
    const ended = () => noteRunEnded({ profileId })
    p.then(ended, ended)
  }
  return p
}

function spawnNow(
  args: string[],
  timeoutMs: number,
  stdinData: string | undefined,
  home: string | null,
  signal: AbortSignal | undefined,
  cwd: string,
  projectGate: ProjectGateResult | null,
  extraEnv: Record<string, string> = {},
  onStdout?: (chunk: string) => void,
): Promise<{ code: number; stdout: string; stderr: string }> {
  // The environment is composed OUTSIDE the promise executor. withAccountHome
  // THROWS to refuse a managed launch (the project gate found an authority key
  // in this directory's own settings), and a throw inside the executor
  // rejected this promise -- the one failure shape every other exit here
  // (timeout, abort, spawn error, non-zero exit) does not have. Neither of the
  // callers that await this catch a rejection: a refused KPI extraction took a
  // finished insights run to `failed` instead of "report ready, KPIs
  // unavailable" (adversarial review, MAJOR). The refusal is a `{ code: 1 }`
  // like the rest, with the refusal text -- file and key, never a value -- on
  // stderr where the caller's own reporting already looks.
  let env: Record<string, string>
  try {
    // `headless` is the launch id the Accounts panel shows beside a finding:
    // these runs have no PTY session to name, and a report with no launch on
    // it is a report nobody can place.
    env = { ...withAccountHome({ ...process.env } as Record<string, string>, home, { launchId: 'headless', cwd, probe: true, projectGate }), ...extraEnv }
  } catch (e) {
    const message = (e as Error)?.message ?? String(e)
    logError(`[claude-headless] Not spawning: ${message}`)
    // The sentence only: the log marker in front of it is for the log, and
    // this text is shown as it stands (a KPI run's reason, a Sentinel failure).
    return Promise.resolve({ code: 1, stdout: '', stderr: launchRefusalText(message) })
  }
  // How the run starts. Windows: Claude Code by the full path found in PATH's
  // folders (claude-cli-probe.ts CLAUDE_WINDOWS_NAMES, in that order), never
  // through a shell; an npm claude.cmd through the system cmd.exe with plain
  // arguments (windows-programs.ts), and the child looks for the programs it
  // starts by name only in PATH's folders. Not found, or an argument a batch
  // file would re-read: nothing is started, and the result says why. The PATH
  // walk never runs on the event loop: a recent answer of it (the CLI check
  // asks every 30 s) starts the run at once, as a cached gate verdict does;
  // without one the walk runs one stat at a time and the run starts after it,
  // unless it was cancelled meanwhile. POSIX: see below.
  if (process.platform === 'win32') {
    const startWith = (bin: string | null): Promise<HeadlessResult> => {
      const how = bin ? windowsStartCommand(bin, args, env) : { refused: CLAUDE_NOT_ON_PATH }
      if ('refused' in how) {
        logError(`[claude-headless] Not spawning: ${how.refused}`)
        return Promise.resolve({ code: 1, stdout: '', stderr: how.refused })
      }
      const run = () => runHeadless({ file: how.file, args: how.args, opts: { windowsHide: true, env: how.env, cwd, ...(how.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}) } }, args, timeoutMs, stdinData, home, signal, onStdout)
      // ADR-025: a claude.exe started directly (not an npm claude.cmd, which
      // cmd.exe starts) may be a new file this run has not started yet, whose
      // first start holds the start call while the OS checks it. That first
      // start runs off the main thread first: the program found above in
      // PATH's folders, with Claude's --version environment. A pre-start,
      // never a gate; a run cancelled meanwhile answers at once and starts
      // nothing.
      if (how.file !== bin) return run()
      return warmUnlessAborted(bin, signal).then(() => {
        if (signal?.aborted) {
          logInfo('[claude-headless] Aborted before it started')
          return { code: 1, stdout: '', stderr: '\nAborted' }
        }
        return run()
      })
    }
    const recent = recentClaudeOnWindows(env)
    if (recent) return startWith(recent)
    return findClaudeOnWindowsAsync(env).then((bin) => {
      if (signal?.aborted) {
        logInfo('[claude-headless] Aborted before it started')
        return { code: 1, stdout: '', stderr: '\nAborted' }
      }
      return startWith(bin)
    })
  }
  // POSIX: Claude Code by its full path, with no shell. The run waits for the
  // lookup (claudeProgramOffWindows: one already known and still there, else
  // the folders of PATH, then the CLI probe; the whole of it bounded and ended
  // at once by an abort). With none, nothing is started, and the result says
  // why.
  const startPosix = (claude: string): Promise<HeadlessResult> => {
    if (withClaudeFolderOnPath(env, claude) !== env) logInfo(`[claude-headless] Claude Code's folder put first on PATH: ${path.posix.dirname(claude)}`)
    const runEnv = claudeRunEnvOffWindows(env, claude)
    return runHeadless({ file: claude, args, opts: { windowsHide: true, env: runEnv, cwd } }, args, timeoutMs, stdinData, home, signal, onStdout)
  }
  // Once the app is quitting, no lookup starts a process for this run either.
  const held = quitHold<HeadlessResult>('a headless Claude Code run')
  if (held) return signal ? Promise.race([held, answerOnAbort(signal)]) : held
  return claudeProgramOffWindows(env, process.platform, signal).then((claude) => {
    if (signal?.aborted) {
      logInfo('[claude-headless] Aborted before it started')
      return { code: 1, stdout: '', stderr: '\nAborted' }
    }
    if (claude) return startPosix(claude)
    logError(`[claude-headless] Not spawning: ${CLAUDE_NOT_IN_LOGIN_FOLDERS}`)
    return { code: 1, stdout: '', stderr: CLAUDE_NOT_IN_LOGIN_FOLDERS }
  })
}

type HeadlessResult = { code: number; stdout: string; stderr: string }

/** The first-start warm-up of `bin` (ADR-025), or the run's abort, whichever
 *  comes first: an abort during the warm-up answers at once, as it does once
 *  the run has started, rather than when the warm-up returns. The warm-up
 *  itself goes on (it runs only `--version`, with Claude's --version
 *  environment); a run aborted before it starts asks for none. */
function warmUnlessAborted(bin: string, signal: AbortSignal | undefined): Promise<void> {
  if (signal?.aborted) return Promise.resolve()
  const warm = warmFirstStart(bin, () => ({ env: claudeVersionRunEnv(process.env, 'win32') }))
  if (!signal) return warm.then(() => undefined, () => undefined)
  return new Promise<void>((resolve) => {
    const done = (): void => {
      signal.removeEventListener('abort', done)
      resolve()
    }
    signal.addEventListener('abort', done, { once: true })
    warm.then(done, done)
  })
}

/** The answer a run aborted before it started gives, once `signal` aborts
 *  (at once when it has). */
function answerOnAbort(signal: AbortSignal): Promise<HeadlessResult> {
  return new Promise((resolve) => {
    const done = (): void => {
      logInfo('[claude-headless] Aborted before it started')
      resolve({ code: 1, stdout: '', stderr: '\nAborted' })
    }
    if (signal.aborted) done()
    else signal.addEventListener('abort', done, { once: true })
  })
}

/** Start the run as `start` says and settle on its exit, its timeout or an
 *  abort (the process tree ended either way). */
function runHeadless(
  start: { file: string; args: string[]; opts: SpawnOptions },
  args: string[],
  timeoutMs: number,
  stdinData: string | undefined,
  home: string | null,
  signal: AbortSignal | undefined,
  onStdout?: (chunk: string) => void,
): Promise<HeadlessResult> {
  // Once the before-quit teardown has run, no run starts, on any platform and
  // for any program (quit-hold.ts): it is never answered, unless it is
  // aborted, which still answers at once. A direct claude.exe on Windows is
  // held by its warm-up too; macOS, Linux and an npm claude.cmd were not.
  const held = quitHold<HeadlessResult>('a headless Claude Code run')
  if (held) return signal ? Promise.race([held, answerOnAbort(signal)]) : held
  return new Promise((resolve) => {
    logInfo(`[claude-headless] Spawning: claude ${optionNames(args)}${stdinData ? ' (with stdin)' : ''}${home ? ' (account home)' : ''}`)

    const proc = spawn(start.file, start.args, start.opts)

    // Pipe prompt via stdin if provided
    if (stdinData && proc.stdin) {
      proc.stdin.write(stdinData)
      proc.stdin.end()
    }

    let stdout = ''
    let stderr = ''
    let resolved = false
    // PR 4 (owner answers review): stdout is decoded across chunks, so a
    // character cut between two chunks arrives whole; bytes still held when
    // the run settles are read as before (a cut character).
    const decoder = new StringDecoder('utf8')
    let flushed = false
    const allStdout = () => { if (!flushed) { flushed = true; stdout += decoder.end() } return stdout }

    const timeout = setTimeout(() => {
      if (!resolved) {
        resolved = true
        logError(`[claude-headless] Timed out after ${timeoutMs / 1000}s`)
        killHeadlessTree(proc)
        resolve({ code: 1, stdout: allStdout(), stderr: stderr + '\nTimed out after ' + (timeoutMs / 1000) + 's' })
      }
    }, timeoutMs)

    // External cancel (Sentinel disable / re-run / account change): kill the
    // whole tree like the timeout path. On Windows proc can be the system
    // cmd.exe running an npm claude.cmd, or a claude.exe with children of its
    // own, so a plain proc.kill() would orphan the rest; killHeadlessTree
    // taskkills the tree by pid.
    const onAbort = () => {
      if (resolved) return
      resolved = true
      clearTimeout(timeout)
      logInfo('[claude-headless] Aborted; killing process tree')
      killHeadlessTree(proc)
      resolve({ code: 1, stdout: allStdout(), stderr: stderr + '\nAborted' })
    }
    if (signal?.aborted) onAbort()
    else signal?.addEventListener('abort', onAbort, { once: true })

    proc.stdout?.on('data', (data) => {
      const chunk = typeof data === 'string' ? data : decoder.write(data)
      stdout += chunk
      if (onStdout) { try { onStdout(chunk) } catch { /* a callback never breaks the run */ } }
    })
    proc.stderr?.on('data', (data) => { stderr += data.toString() })

    proc.on('error', (err) => {
      if (!resolved) {
        resolved = true
        clearTimeout(timeout)
        logError('[claude-headless] Spawn error:', err.message)
        resolve({ code: 1, stdout: allStdout(), stderr: stderr + '\n' + err.message })
      }
    })

    proc.on('close', (code) => {
      if (!resolved) {
        resolved = true
        clearTimeout(timeout)
        logInfo(`[claude-headless] Process exited with code ${code}`)
        resolve({ code: code ?? 1, stdout: allStdout(), stderr })
      }
    })
  })
}
