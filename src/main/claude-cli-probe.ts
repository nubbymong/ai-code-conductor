import { execFile, type ChildProcess } from 'child_process'
import * as os from 'os'
import { posix } from 'path'
import { logInfo } from './debug-logger'
import { quitHold } from './quit-hold'
import { findInInstallFolder, installedPathOf, installFolderOf, keepInstallFolderAnswer } from './assistant-install-folder'
import { absolutePosixPathEntries, findInLoginShell, findOnPosixPathAsync, keptLoginShellPath, loginShellNamesProgram, loginShellPathReadAsync, loginShellWithOwnPath, programAShellNamed, shFamilyLoginShell, withLoginShellFolders, withPathFolders } from './login-shell'
import { findOnWindowsPathAsync, findWithPowerShellProfile, folderFileTest, isRegularFileAsync, pathWalkDeadline, windowsEnvValue, windowsPathRefreshCount, withPathWalkDeadline, type PathWalkInFlight, type PowerShellProfileLookup } from './windows-programs'

/**
 * Is the `claude` CLI actually INSTALLED on this machine?
 *
 * Claude Code's own files (`~/.claude/projects`, `~/.claude.json`) say nothing
 * about the binary: they stay after it is removed, and are not there before its
 * first use. First-run setup once pushed straight past its Claude Code step on
 * a machine with no Claude Code, spawned a PTY that printed
 * "'claude' is not recognized", and dropped the user into an app in which nothing
 * can ever launch (#, phase 7 item B).
 *
 * `resolveClaudeBinary()` cannot answer it either: off Windows it returns a
 * name or a path without asking whether the file exists, which is the right
 * answer for a spawn and the wrong one for a gate.
 *
 * So probe for real, and probe the way Claude Code will actually be launched:
 *   - Windows: claude.exe / claude.cmd / claude.bat found in-process in the
 *     folders PATH names (windows-programs.ts), no process at all. When none
 *     is there, Windows PowerShell is asked with the user's profile, which a
 *     Claude session's PowerShell also runs (claudeFromPowerShellProfile: a
 *     version manager such as fnm puts its folder on PATH only there); its
 *     answer, found or not, is kept until PATH is next brought up to date
 *     (the refresh at start, or a check the user asks for).
 *   - POSIX: what a Claude session's launcher will run. A login shell outside
 *     the sh family (written for fish and PowerShell 7.3 or later) is asked
 *     for the PATH it builds, and Claude Code is looked for in that PATH's
 *     absolute folders (claudeInLoginShellPathAsync), as the launch names it.
 *     Otherwise, when it reports no PATH, or when Claude Code is not in it,
 *     the launcher's own sh-family LOGIN shell answers
 *     (login-shell.ts findInLoginShell: `command -v claude` and the PATH it
 *     looked in, between markers, so a line a profile prints is never the
 *     answer; asked once more as an interactive shell when that names none,
 *     for a PATH set up only in .bashrc or .zshrc), so PATH picks up
 *     Homebrew, nvm, asdf and friends. A plain `which` from Electron's own
 *     environment would report "missing" for a CLI the login shell can see
 *     perfectly well. `which` is only the fallback after that.
 *
 * ASYNC, and that is a security property rather than a style choice
 * (adversarial review, 2026-09-01 — DoS). This used to be `execFileSync`: up to
 * THREE sequential 8s probes, each of which BLOCKS the main process outright —
 * no IPC served, no PTY data pumped, no window repainted, for up to 24 seconds.
 * `setup:probeCli` is an ungated renderer channel, so any renderer could freeze
 * the whole app on demand simply by invoking it; and even in normal use a
 * hanging login shell (a slow network mount in an rc file is the classic) stalls
 * the app rather than one dialog. `execFile` answers the same question on the
 * event loop, and overlapping calls coalesce onto ONE probe (see `inFlight`), so
 * a loop of invocations costs one process set instead of three per call.
 */
export interface ClaudeCliProbe {
  /** True only when a probe found Claude Code. Fail-closed on error. */
  installed: boolean
  /** Its full path, when one was found: the only form the app runs. A shell
   *  that names it by an alias or a function alone gives none. */
  path?: string
  /** Which probe answered (or last failed) -- for the log and the notice. */
  probe: string
}

/** Trim, take the first line, and reject the empty/whitespace answer. */
function firstLine(out: string | Buffer): string | null {
  const line = out.toString().split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 0)
  return line || null
}

/**
 * `which`, the fallback after the login shell: resolve its first output line
 * when it exits zero, else null (a miss, a missing binary, a timeout kill or a
 * synchronous spawn throw). Never rejects. stderr is captured by execFile
 * rather than inherited, so a miss cannot leak into whatever terminal launched
 * the app.
 *
 * It always SETTLES, by its timeout plus PROBE_STEP_GRACE_MS at the latest:
 * execFile's timeout only sends SIGTERM, and execFile answers only once the
 * process has exited and its output is closed, which would otherwise keep the
 * probe (and so `inFlight`) unsettled for the life of the app. Settled that
 * way it answers null, and the process is ended with SIGKILL
 * (abandonProbeStep).
 */
function probeOnce(bin: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const settle = (line: string | null): void => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      resolve(line)
    }
    let child: ChildProcess | undefined
    try {
      child = execFile(
        bin,
        args,
        { encoding: 'utf-8', timeout: probeStepTimeoutMs, windowsHide: true },
        (err, stdout) => settle(err ? null : firstLine(stdout ?? '')),
      )
    } catch {
      settle(null)
      return
    }
    if (settled) return
    timer = setTimeout(() => {
      settle(null)
      abandonProbeStep(child)
    }, probeStepTimeoutMs + PROBE_STEP_GRACE_MS)
    timer.unref?.()
  })
}

/** How long one probe process may run before execFile ends it (SIGTERM),
 *  and the grace after that by which the probe settles anyway (probeOnce). */
const PROBE_STEP_TIMEOUT_MS = 8000
const PROBE_STEP_GRACE_MS = 1000
let probeStepTimeoutMs = PROBE_STEP_TIMEOUT_MS

/** Test seam: one probe process's timeout (null puts PROBE_STEP_TIMEOUT_MS back). */
export function _setProbeStepTimeoutForTest(ms: number | null): void {
  probeStepTimeoutMs = ms ?? PROBE_STEP_TIMEOUT_MS
}

/** End a probe process that outlived its timeout and grace; the probe has
 *  settled by then. Nothing is killed once the process has exited (its pid
 *  may be another's by then); the streams are destroyed either way, so a
 *  process it started that holds them cannot keep them open. Best-effort,
 *  never throws. */
function abandonProbeStep(child: ChildProcess | undefined): void {
  if (!child) return
  try {
    if (child.exitCode == null && child.signalCode == null) child.kill?.('SIGKILL')
    child.stdout?.destroy?.()
    child.stderr?.destroy?.()
  } catch { /* best-effort */ }
}

/** The names Claude Code goes by on Windows, in the order every check and
 *  every start asks them: claude.exe in any folder PATH names, then
 *  claude.cmd, then claude.bat (claude-cli-version.ts findClaudeOnWindowsPath's
 *  order). One list, so a check never says installed for a program no start
 *  would run. */
export const CLAUDE_WINDOWS_NAMES: readonly string[] = Object.freeze(['claude.exe', 'claude.cmd', 'claude.bat'])

/** What a check or a start says when Claude Code is in none of PATH's folders. */
export const CLAUDE_NOT_ON_PATH = `Claude Code was not found in a folder PATH names (${CLAUDE_WINDOWS_NAMES.join(', ')})`

/** What a launch says when the walk of PATH for Claude Code has not ended in
 *  time (windows-programs.ts WINDOWS_PATH_WALK_WAIT_MS): a folder PATH names
 *  has not answered, so whether Claude Code is in it is not known. Not the
 *  not-found message: nothing here says Claude Code is missing. The launch
 *  starts nothing, and never the Claude Code of a later folder. */
export const CLAUDE_PATH_NOT_ANSWERING = 'Claude Code was not started: a folder PATH names did not answer in time (a network share that cannot be reached, for example), so the app cannot tell which Claude Code PATH names first. Try again in a moment, or take that folder out of PATH.'

/** What a launch says when it was asked for before the walk of PATH for
 *  Claude Code had an answer to read (2.1.3-beta.5): the walk is made off the
 *  event loop, one launch at a time is held for it (providers/claude/launch-walk.ts),
 *  and this one was asked for in the moment between. Not the not-found
 *  message: the walk has not said Claude Code is missing. The launch starts
 *  nothing; the walk goes on, and the next launch reads its answer. */
export const CLAUDE_LOOKUP_UNDER_WAY = 'Claude Code was not started: the app was still looking for it in the folders PATH names. Try again in a moment.'

/** How long an answer of findClaudeOnWindowsAsync is reused by
 *  recentClaudeOnWindows. The CLI check asks every 30 s while the app runs. */
export const CLAUDE_LOOKUP_REUSE_MS = 60_000

/** Recent walks, by the PATH value each walked (a profile run's PATH differs
 *  from the app's: it adds the profile's own folder), `found` null for a
 *  walk that found nothing. A few only. */
const recentLookups = new Map<string, { found: string | null; at: number }>()
const RECENT_LOOKUPS_KEPT = 8

/** The walk of PATH for Claude Code under way, by the PATH value it walks,
 *  with the deadline of whoever waits for it. One walk per PATH value at a
 *  time, for every caller with no file test of its own: the CLI check every
 *  30 s, the start, a launch, a headless run. So a folder on a share that is
 *  down is asked by one walk, not by one more for each of them. */
const walksInFlight = new Map<string, PathWalkInFlight<string | null>>()
/** Moved by the test seam, so a walk still under way from an earlier case keeps nothing. */
let walkEpoch = 0
/** The PATH values whose last walk failed (it threw) with no answer since, and
 *  when. A failure older than CLAUDE_LOOKUP_REUSE_MS is not counted. */
const failedWalks = new Map<string, number>()

/** The walk of `env`'s PATH under way, or a new one. The walk asks every
 *  folder in PATH's order and waits for each answer, however long one takes
 *  (windows-programs.ts folderFileTest: one file test at a time in a
 *  folder): it never goes past a folder that has not answered, so what it
 *  names is what a walk in place would name. Its answer is kept when it
 *  ends, and only then. Its one deadline begins with it: whoever waits for
 *  the walk reads it, and so do the walk's file tests, which wait behind
 *  another walk's test in a folder until then and no longer. */
function sharedClaudeWalk(env: NodeJS.ProcessEnv, now: () => number): PathWalkInFlight<string | null> {
  const pathValue = windowsEnvValue(env, 'PATH') ?? ''
  const running = walksInFlight.get(pathValue)
  if (running) return running
  const epoch = walkEpoch
  const deadline = pathWalkDeadline()
  // The walk begins in this turn; one that throws before it has anything to
  // wait for is a walk that kept no answer.
  const run: Promise<string | null> = new Promise<string | null>((resolve) => { resolve(findOnWindowsPathAsync(CLAUDE_WINDOWS_NAMES, env, folderFileTest(undefined, deadline), 'name')) })
    .then((found) => {
      if (epoch === walkEpoch) { failedWalks.delete(pathValue); recordClaudeOnWindows(pathValue, found, now()) }
      return found
    }, (err: unknown) => {
      // A walk that failed has no answer, and the launch is told to try
      // again. One that fails twice in a row for the same PATH keeps "none":
      // the launch then says Claude Code was not found, not "try again" for
      // ever, and the PATH is walked again once that answer is a minute old.
      // A failure more than a minute old is not the first of two in a row.
      if (epoch === walkEpoch) {
        const at = now()
        const before = failedWalks.get(pathValue)
        if (before !== undefined && at - before < CLAUDE_LOOKUP_REUSE_MS) { failedWalks.delete(pathValue); recordClaudeOnWindows(pathValue, null, at) } else failedWalks.set(pathValue, at)
        logInfo(`[claude-provider] the walk of PATH for Claude Code failed: ${err instanceof Error ? err.message : String(err)}`)
      }
      throw err
    })
    .finally(() => { if (walksInFlight.get(pathValue)?.run === run) walksInFlight.delete(pathValue) })
  const walk = withPathWalkDeadline(run, deadline)
  walksInFlight.set(pathValue, walk)
  return walk
}

/** findClaudeOnWindowsAsync's answer, whether the PowerShell profile gave
 *  it, and whether the profile was consulted at all (not while Claude Code
 *  is switched off, nor before main has set that rule). */
async function findClaudeOnWindowsWithSource(
  env: NodeJS.ProcessEnv,
  stat: ((p: string) => Promise<boolean>) | undefined,
  now: () => number,
): Promise<{ found: string | null; viaProfile: boolean; profileConsulted: boolean }> {
  const found = await claudeOnWindowsPathAsync(env, stat, now)
  if (found) return { found, viaProfile: false, profileConsulted: false }
  if (!profileLookupMayRun()) return { found: null, viaProfile: false, profileConsulted: false }
  const viaProfile = await claudeFromPowerShellProfile(stat ?? isRegularFileAsync)
  return { found: viaProfile, viaProfile: viaProfile !== null, profileConsulted: true }
}

/** Claude Code on Windows, found IN-PROCESS in the folders PATH names (`env`),
 *  in CLAUDE_WINDOWS_NAMES order, one stat at a time off the event loop
 *  (windows-programs.ts findOnWindowsPathAsync). When none is there, Claude
 *  Code as the user's PowerShell profile finds it (claudeFromPowerShellProfile:
 *  its kept answer, or the question when there is none yet); null when that
 *  finds none either. The walk's answer is kept for recentClaudeOnWindows. */
export async function findClaudeOnWindowsAsync(
  env: NodeJS.ProcessEnv,
  stat?: (p: string) => Promise<boolean>,
  now: () => number = Date.now,
): Promise<string | null> {
  return (await findClaudeOnWindowsWithSource(env, stat, now)).found
}

/** For the CLI check on Windows: true when Claude Code is found (the walk of
 *  PATH, else the PowerShell profile), false when it was asked for and is not
 *  there, null when it could not be told: the walk found none and the
 *  question to the user's PowerShell profile got no answer (it did not start
 *  or timed out) with no path an earlier question named, and a retry of that
 *  question is still to come. A kept failure is read as it stands, so the
 *  bar's confirm 2 s later gets null too, and the next ask after the retry
 *  (PROFILE_RETRY_AFTER_FAILURE_MS) asks the profile again. Null is not "not
 *  found": a PC that has Claude Code must not read as one that has not for
 *  the minutes a slow profile takes. It does not last: once the retry has
 *  failed too (the second failure at the same PATH refresh count, kept like an
 *  answer, retryAt null) nothing is asked again until a check the user asks
 *  for, so the answer is false, the dot goes red, reads Not found and opens
 *  the install help. Not while Claude Code is switched off or before main has
 *  set that rule (nothing is asked, so the answer is false, as before). It
 *  rejects when the walk of PATH fails (with no file test passed it awaits the
 *  shared walk, which rethrows); the CLI check reads that as null. */
export async function checkClaudeOnWindowsAsync(
  env: NodeJS.ProcessEnv,
  stat?: (p: string) => Promise<boolean>,
  now: () => number = Date.now,
): Promise<boolean | null> {
  const { found, profileConsulted } = await findClaudeOnWindowsWithSource(env, stat, now)
  if (found !== null) return true
  if (!profileConsulted) return false
  const kept = profileKept
  // A retry still to come: null. None left (the second failure was kept like an answer): false.
  return kept !== null && kept.failed && kept.found === null && kept.refreshes === windowsPathRefreshCount() && kept.retryAt !== null ? null : false
}

/** Claude Code in the folders PATH names (`env`): the walk alone, in a
 *  launch's order (CLAUDE_WINDOWS_NAMES, claude.exe in any folder before
 *  claude.cmd in any), one stat at a time off the event loop
 *  (windows-programs.ts findOnWindowsPathAsync), a full path or null. The
 *  PowerShell profile is not read and not asked. The answer is kept for
 *  recentClaudeOnWindows under the PATH value that was walked, so a launch
 *  soon after on that PATH does not walk again, in place. Callers that pass
 *  no file test of their own share one walk per PATH value (sharedClaudeWalk)
 *  and each waits for it as long as it takes. The first step of
 *  every lookup (findClaudeOnWindowsAsync), and by itself what the start
 *  decides by (providers/claude/start-lookup.ts): there the profile's question waits
 *  for the PATH the refresh leaves, and the walk is never made in place,
 *  because a PATH folder on a share that does not answer can hold one file
 *  test for tens of seconds. */
export async function claudeOnWindowsPathAsync(
  env: NodeJS.ProcessEnv,
  stat?: (p: string) => Promise<boolean>,
  now: () => number = Date.now,
): Promise<string | null> {
  if (!stat) return sharedClaudeWalk(env, now).run
  const pathValue = windowsEnvValue(env, 'PATH') ?? ''
  const found = await findOnWindowsPathAsync(CLAUDE_WINDOWS_NAMES, env, stat, 'name')
  recordClaudeOnWindows(pathValue, found, now())
  return found
}

/** For a launch, which waits a bounded time: the walk of `env`'s PATH for
 *  Claude Code (the one under way, or a new one), waited for until it ends
 *  (true: its answer is kept) or until its deadline passes with a folder
 *  still unanswered (false: no answer is kept, and none is made up;
 *  windows-programs.ts WINDOWS_PATH_WALK_WAIT_MS, counted from the walk's
 *  own start, so a launch that joins a walk already past it does not wait at
 *  all). Never rejects. */
export function claudeOnWindowsPathAnswered(env: NodeJS.ProcessEnv): Promise<boolean> {
  return sharedClaudeWalk(env, Date.now).answered
}

/** Whether the walk of `env`'s PATH for Claude Code under way has passed
 *  its deadline with a folder still unanswered. A launch with no answer to
 *  read is then refused (CLAUDE_PATH_NOT_ANSWERING), and does not walk PATH
 *  in place, where that same folder would hold the main process. Reads no
 *  file. */
export function claudeOnWindowsPathUnanswered(env: NodeJS.ProcessEnv): boolean {
  return walksInFlight.get(windowsEnvValue(env, 'PATH') ?? '')?.overdue === true
}

/** Keep an answer of a PATH walk for Claude Code under `pathValue`, a walk
 *  that found nothing included (it replaces what was kept for that PATH). */
export function recordClaudeOnWindows(pathValue: string, found: string | null, at: number): void {
  recentLookups.delete(pathValue)
  recentLookups.set(pathValue, { found, at })
  while (recentLookups.size > RECENT_LOOKUPS_KEPT) recentLookups.delete(recentLookups.keys().next().value as string)
}

/** The Claude Code a walk of the same PATH value found less than
 *  CLAUDE_LOOKUP_REUSE_MS ago; when that walk found none, the path the
 *  PowerShell profile last named (claudeFromPowerShellProfileForLaunch:
 *  without a current answer it also starts the question in the background);
 *  otherwise null. Synchronous and reads no file, so a caller that cannot
 *  wait (the session launch) skips the walk while the answer is recent. A
 *  caller with no recent walk of its own PATH walks it first, so a Claude
 *  Code in that PATH always comes before the profile's. */
export function recentClaudeOnWindows(env: NodeJS.ProcessEnv, now: () => number = Date.now): string | null {
  const kept = recentLookups.get(windowsEnvValue(env, 'PATH') ?? '')
  if (!kept) return null
  const age = now() - kept.at
  if (age < 0 || age >= CLAUDE_LOOKUP_REUSE_MS) return null
  return kept.found ?? claudeFromPowerShellProfileForLaunch()
}

/** Whether recentClaudeOnWindows would name a Claude Code now, asked without
 *  starting anything: the PowerShell profile's kept path is read, and its
 *  question is NOT started (recentClaudeOnWindows starts it in the
 *  background when there is no current answer). For a decision that must
 *  change nothing: whether a launch has a walk to wait for
 *  (providers/claude/launch-walk.ts). Reads no file. */
export function claudeOnWindowsKnown(env: NodeJS.ProcessEnv, now: () => number = Date.now): boolean {
  const kept = recentLookups.get(windowsEnvValue(env, 'PATH') ?? '')
  if (!kept) return false
  const age = now() - kept.at
  if (age < 0 || age >= CLAUDE_LOOKUP_REUSE_MS) return false
  if (kept.found) return true
  return profileLookupMayRun() && !!profileKept?.found
}

/** Whether a walk of the same PATH value ended less than
 *  CLAUDE_LOOKUP_REUSE_MS ago, whatever it found. A launch that reads no
 *  Claude Code from recentClaudeOnWindows then has its answer (none in PATH's
 *  folders, none from the PowerShell profile) and does not walk PATH again
 *  in place (providers/claude/spawn.ts findClaudeOnWindows): the walk a
 *  launch waits for is made off the event loop, before it
 *  (providers/claude/launch-walk.ts). Reads no file. */
export function claudeOnWindowsPathWalkedRecently(env: NodeJS.ProcessEnv, now: () => number = Date.now): boolean {
  const kept = recentLookups.get(windowsEnvValue(env, 'PATH') ?? '')
  if (!kept) return false
  const age = now() - kept.at
  return age >= 0 && age < CLAUDE_LOOKUP_REUSE_MS
}

// -- Windows: Claude Code that only the user's PowerShell profile puts on PATH --
//
// A Claude session on Windows runs in Windows PowerShell, which runs the
// user's profile, and a version manager such as fnm puts its folder (with an
// npm-installed claude.cmd in it) on PATH only there. The app's own PATH then
// names no Claude Code, and every check and start would say it was not found
// while a terminal runs it. So when the walk of the app's PATH finds none,
// Windows PowerShell is asked WITH the profile where Claude Code is
// (windows-programs.ts findWithPowerShellProfile: by its full path in the
// system folder, a fixed command searching only PATH's drive-letter folders,
// in the home folder, off the event loop, one plain drive-absolute answer of
// an existing claude.exe, claude.cmd or claude.bat, never a share or a file
// in the folder it ran in).
//
// One question at a time, and its answer, found or not, is kept for the run:
// a machine without Claude Code does not run the user's profile again for
// the CLI check every 30 s, a start, or a background run. A question with no
// answer to go by (it timed out, for example while Windows is still signing
// in) is not an answer: it may be asked once more,
// PROFILE_RETRY_AFTER_FAILURE_MS later, and keeps the path an earlier
// question named. The kept answer becomes stale each time this process's
// PATH is brought up to date (windows-programs.ts windowsPathRefreshCount):
// by the refresh at start (providers/claude/start-lookup.ts), by each check the user
// asked for (Check again on the setup screen or in Settings, a provider's
// setup page, the check after an install ends: each brings PATH up to date
// first), and once more when such a refresh ends having added folders (an
// answer of a question asked while it ran is for the PATH from before). The
// next lookup then asks again, and a check that started after it never takes
// the answer of a question that started before it. The CLI check every 30 s
// and a launch never move it. Stale is not wrong: until the new answer arrives a
// start keeps using the path last named, so it is never refused because of a
// check about another provider. It is also asked again when a path it gave
// is no longer a file. Never while Claude Code is switched off, nor before
// main has set that rule at start (setClaudeProfileLookupAllowed).

/** The probe label when the PowerShell profile answered. */
export const CLAUDE_PROFILE_PROBE = 'Windows PowerShell profile (Get-Command claude.exe, claude.cmd, claude.bat)'

/** How long after a question with no answer to go by (timed out, did not
 *  start) the profile may be asked once more, by any lookup. Long enough that
 *  a slow profile never runs on every 30 s CLI check. */
export const PROFILE_RETRY_AFTER_FAILURE_MS = 3 * 60_000

/** WP2: whether the PowerShell profile may be asked now. Not while Claude
 *  Code is switched off: main sets this with the version probe's rule at
 *  start, before any window exists (claude-cli-version.ts
 *  setClaudeCliProbeAllowed). Until it is set, it may NOT: the user's
 *  profile is run only once main has its launch rule (and never by a unit
 *  test that does not ask for it). */
const PROFILE_LOOKUP_NOT_SET = (): boolean => false
let profileLookupAllowed: () => boolean = PROFILE_LOOKUP_NOT_SET

export function setClaudeProfileLookupAllowed(allowed: () => boolean): void {
  profileLookupAllowed = allowed
}

function profileLookupMayRun(): boolean {
  try { return profileLookupAllowed() === true } catch { return false }
}

/** The profile's last answer: `found` null for none; `refreshes` the PATH
 *  refresh count when it was asked (windowsPathRefreshCount: the refresh at
 *  start, each check the user asked for, and once more for a refresh that
 *  added folders); `failed` when there was no answer to go by (`found` is
 *  then the path an earlier question named, if any), and `retryAt` when it
 *  may be asked once more for the same count. */
interface ProfileAnswer { found: string | null; refreshes: number; failed: boolean; retryAt: number | null }
let profileKept: ProfileAnswer | null = null
/** The question running, and that count when it started. */
let profileInFlight: { run: Promise<string | null>; refreshes: number } | null = null
/** Moved by the test seam, so a question still running from an earlier case keeps nothing. */
let profileEpoch = 0

function askProfile(): Promise<string | null> {
  const epoch = profileEpoch
  const refreshes = windowsPathRefreshCount()
  const run = findWithPowerShellProfile(CLAUDE_WINDOWS_NAMES)
    .catch((): PowerShellProfileLookup => ({ outcome: 'failed' }))
    .then((answer) => {
      const prev = profileKept
      const failed = answer.outcome === 'failed'
      // No answer to go by: the path an earlier question named still stands.
      const found = answer.outcome === 'found' ? answer.path : failed ? prev?.found ?? null : null
      if (epoch !== profileEpoch) return found
      // The first such question for this count may be asked once more, a
      // while later; a second is kept like an answer.
      const again = failed && !(prev && prev.failed && prev.refreshes === refreshes)
      profileKept = { found, refreshes, failed, retryAt: again ? Date.now() + PROFILE_RETRY_AFTER_FAILURE_MS : null }
      profileInFlight = null
      logInfo(answer.outcome === 'found'
        ? `[setup] Claude CLI found: ${found} (${CLAUDE_PROFILE_PROBE})`
        : failed
          ? `[setup] Windows PowerShell gave no answer about Claude CLI (it did not start or did not answer in time); ${again ? 'asked once more in a few minutes' : 'asked again after a check you ask for'}`
          : '[setup] Claude CLI NOT found through the Windows PowerShell profile either; asked again after a check you ask for')
      return found
    })
  profileInFlight = { run, refreshes }
  return run
}

/** The profile's answer while it is current: the path, null when it found
 *  none, undefined when there is none to read (never asked, the PATH refresh
 *  count moved after it: the refresh at start, a check the user asked for,
 *  or a refresh that ended having added folders; or a question with no
 *  answer may now be asked once more). Synchronous; reads no file, starts
 *  nothing. */
export function keptClaudeFromPowerShellProfile(): string | null | undefined {
  const kept = profileKept
  if (!kept || kept.refreshes !== windowsPathRefreshCount()) return undefined
  if (kept.retryAt !== null && Date.now() >= kept.retryAt) return undefined
  return kept.found
}

/** The current answer, the question already running, or a new one. Nothing
 *  while Claude Code is switched off. */
function joinOrAsk(): Promise<string | null> {
  if (!profileLookupMayRun()) return Promise.resolve(null)
  if (profileInFlight) return profileInFlight.run
  const kept = keptClaudeFromPowerShellProfile()
  return kept !== undefined ? Promise.resolve(kept) : askProfile()
}

/** The answer for a lookup now. A question that started before the PATH
 *  refresh count last moved (the refresh at start, a check the user asked
 *  for, a refresh that ended having added folders) may answer for a profile
 *  or a PATH that has changed since, so it is waited for and the profile
 *  asked once more (still one question at a time: the lookups waiting on it
 *  share the next one). */
function profileQuestionForNow(): Promise<string | null> {
  const running = profileInFlight
  if (running && running.refreshes !== windowsPathRefreshCount()) return running.run.then(joinOrAsk, joinOrAsk)
  return joinOrAsk()
}

/** On Windows, for a check whose walk of PATH found no Claude Code: Claude
 *  Code as the user's PowerShell profile finds it. The current answer when
 *  there is one (a path only while `stat` still finds a file there), else
 *  the question for now (profileQuestionForNow: the one running, or Windows
 *  PowerShell asked now). Null when it finds none, and while Claude Code is
 *  switched off (nothing is asked or kept then). Never rejects. */
export async function claudeFromPowerShellProfile(stat: (p: string) => Promise<boolean> = isRegularFileAsync): Promise<string | null> {
  if (!profileLookupMayRun()) return null
  const kept = keptClaudeFromPowerShellProfile()
  if (kept === null) return null
  if (kept !== undefined) {
    let still = false
    try { still = (await stat(kept)) === true } catch { still = false }
    if (still) return kept
    if (profileKept?.found === kept) profileKept = null
  }
  return profileQuestionForNow()
}

/** For a start, which cannot wait: ask the PowerShell profile in the
 *  background when there is no current answer and no question running for
 *  this PATH refresh count (and Claude Code is on). Never waits; the next
 *  start reads the answer. */
export function startClaudeProfileLookup(): void {
  if (!profileLookupMayRun() || keptClaudeFromPowerShellProfile() !== undefined) return
  if (profileInFlight && profileInFlight.refreshes === windowsPathRefreshCount()) return
  void profileQuestionForNow()
}

/** For a start, which cannot wait: the Claude Code the PowerShell profile
 *  last named, also when a PATH refresh (the one at start, or a check the
 *  user asked for) has made that answer stale (stale is not wrong, so the
 *  start is not refused for it); null when
 *  it named none, was never asked, or Claude Code is switched off. Without a
 *  current answer the question starts in the background
 *  (startClaudeProfileLookup) for the next start. Synchronous; reads no
 *  file. */
export function claudeFromPowerShellProfileForLaunch(): string | null {
  if (!profileLookupMayRun()) return null
  startClaudeProfileLookup()
  return profileKept?.found ?? null
}

/** Test seam: forget every answer, the PowerShell profile's too, and put its
 *  rule back to not set (the profile is not asked until a case sets it). */
export function _resetClaudeWindowsLookupForTest(): void {
  recentLookups.clear()
  for (const walk of walksInFlight.values()) walk.forget()
  walksInFlight.clear()
  failedWalks.clear()
  walkEpoch += 1
  profileKept = null
  profileInFlight = null
  profileEpoch += 1
  profileLookupAllowed = PROFILE_LOOKUP_NOT_SET
}

/** The Windows probe: an in-process walk of PATH's folders, no process. */
const WINDOWS_PROBE = `PATH walk (${CLAUDE_WINDOWS_NAMES.join(', ')})`

async function runProbe(): Promise<ClaudeCliProbe> {
  if (os.platform() === 'win32') {
    // claude.exe in any folder PATH names, then claude.cmd, then claude.bat
    // (claude-cli-version.ts findClaudeOnWindowsPath's order), each a full
    // path in a fully qualified folder; one stat at a time off the event loop.
    // None there: the PowerShell profile's answer (claudeFromPowerShellProfile).
    const { found, viaProfile, profileConsulted } = await findClaudeOnWindowsWithSource(process.env, undefined, Date.now)
    const probe = viaProfile ? CLAUDE_PROFILE_PROBE : WINDOWS_PROBE
    if (found) {
      logInfo(`[setup] Claude CLI found: ${found} (${probe})`)
      return { installed: true, path: found, probe }
    }
    logInfo(profileConsulted
      ? `[setup] Claude CLI NOT found (${WINDOWS_PROBE}, then the Windows PowerShell profile)`
      : `[setup] Claude CLI NOT found (${WINDOWS_PROBE}; the Windows PowerShell profile is not asked while Claude Code is off)`)
    return { installed: false, probe: WINDOWS_PROBE }
  }

  // os.platform(), not the helper's process.platform default: this file gates
  // on os.platform() above, and the two must agree (they differ only under a
  // test's os mock, which is exactly when it matters).
  // Asked only of a login shell outside the sh family; a sh-family user's
  // probe goes straight to its own login shell, as before.
  const own = loginShellWithOwnPath(process.env, os.platform()) ? await claudeInLoginShellPathAsync(process.env, os.platform()) : null
  if (own?.claude) {
    keepInstallFolderAnswer('claude', null)
    logInfo(`[setup] Claude CLI found: ${own.claude} (the login shell's PATH)`)
    return withLoginShellAnswer({ installed: true, path: own.claude, probe: 'login shell PATH' }, { found: own.claude })
  }
  const shell = shFamilyLoginShell(process.env, os.platform())
  // Only the text between the markers is read. The PATHs it gave are kept:
  // the launcher's shell of a fish or PowerShell user is not their own.
  const asked = await findInLoginShell(shell, process.env, ['claude'], {
    own: !loginShellWithOwnPath(process.env, os.platform()),
    timeoutMs: probeStepTimeoutMs,
    names: loginShellNamesProgram,
  })
  // Found: it named a program between the markers (the interactive shell's
  // answer is taken only for a file). The path is that answer when it is a full
  // path, else the file of that name on the PATH the shell gave; with neither
  // there is no path for the app to run.
  if (asked.interactive || loginShellNamesProgram(asked)) {
    keepInstallFolderAnswer('claude', null)
    const file = asked.files[0]
    const how = asked.interactive ? '-lic' : '-lc'
    // `line`, as the other found line: the log's own list of what it hands on counts both.
    const line = file ?? 'by name only, with no path to run'
    logInfo(`[setup] Claude CLI found: ${line} (${shell} ${how} "command -v claude")`)
    return withLoginShellAnswer({ installed: true, ...(file ? { path: file } : {}), probe: `${shell} ${how} 'command -v claude'` }, file ? { found: file } : 'none')
  }
  // The login shell named none: its plain "not found", or no answer to go by.
  // `which` below never changes that for a headless run (loginShellAnswers).
  const loginShell: LoginShellAnswer = asked.status === 'miss' ? 'miss' : 'none'

  const line = programAShellNamed(await probeOnce('which', ['claude']))
  if (line) {
    keepInstallFolderAnswer('claude', null)
    logInfo(`[setup] Claude CLI found: ${line} (which claude)`)
    return withLoginShellAnswer({ installed: true, path: line, probe: 'which claude' }, loginShell)
  }

  // Where its installer puts it (the package's installFolder), after the login shell and `which`, never before them.
  // A shell that gave no answer may name another, so the folder is asked only when every shell asked has answered.
  if (asked.status !== 'silent' && !(loginShellWithOwnPath(process.env, os.platform()) && own === null)) {
    const installed = await findInInstallFolder(installFolderOf('claude'), os.platform(), process.env)
    keepInstallFolderAnswer('claude', installed)
    if (installed) {
      logInfo(`[setup] Claude CLI found: ${installed} (its installer's folder)`)
      return withLoginShellAnswer({ installed: true, path: installed, probe: "its installer's folder" }, { found: installed })
    }
  }

  logInfo('[setup] Claude CLI NOT found (login shell and `which` both missed)')
  return withLoginShellAnswer({ installed: false, probe: 'command -v claude' }, loginShell)
}

/** What the login shell said, for the program a run starts (keepFoundPath):
 *  the Claude Code it named (`found`), `miss` for its plain "not found"
 *  (its `command -v` exited non-zero), `none` for no answer to go by (ended
 *  by its timeout or a signal, could not start, printed no answer). Never
 *  what `which` said: `which` searches the app's own PATH from the app's working
 *  folder, so an absolute folder it names is on the run's PATH already, and
 *  GNU which answers a relative PATH entry with a full path under that
 *  working folder, which can be another project's claude. Recorded off
 *  Windows only, in a WeakMap so the ClaudeCliProbe the renderer receives
 *  keeps its shape. */
type LoginShellAnswer = { found: string } | 'miss' | 'none'
const loginShellAnswers = new WeakMap<ClaudeCliProbe, LoginShellAnswer>()

function withLoginShellAnswer(result: ClaudeCliProbe, answer: LoginShellAnswer): ClaudeCliProbe {
  loginShellAnswers.set(result, answer)
  return result
}

/** The folder a run off Windows may put first on PATH for the
 *  Claude Code at `claudePath` (withClaudeFolderOnPath),
 *  or null when it may not, which is also the only kind of path kept for a
 *  run (keepFoundPath). Null for no path, a path that is not absolute
 *  (`command -v` names an alias or a function by its name), a last part
 *  that is not exactly `claude`, and a folder with a `:` (no PATH entry can
 *  name it) or a control character in it: C0, DEL, C1, or a Unicode line or paragraph separator. A NUL makes
 *  the start throw; none of them has a place in a folder Claude Code is
 *  installed in, and the folder goes into the debug log. */
export function claudeFolderForPath(claudePath: string | null): string | null {
  if (!claudePath || !posix.isAbsolute(claudePath)) return null
  const name = posix.basename(claudePath)
  if (name !== 'claude') return null
  const folder = posix.dirname(claudePath)
  // eslint-disable-next-line no-control-regex
  return /[:\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(folder) ? null : folder
}

/**
 * The single probe a set of overlapping callers share.
 *
 * `setup:probeCli` is invoked from a dialog that can be clicked repeatedly (and
 * from an effect that can re-fire), so without this a user — or a renderer loop —
 * multiplies the process count by the call count for an answer that cannot
 * change between two calls a millisecond apart. Cleared on settle, so the NEXT
 * call after an install genuinely re-probes. This coalesces concurrent work:
 * probeClaudeCli never answers from an earlier probe. The one thing kept
 * between calls is the path a probe found (lastFound below), which only the
 * runs off Windows read.
 */
let inFlight: Promise<ClaudeCliProbe> | null = null

/** The path kept for the runs off Windows (keepFoundPath): set by a probe whose
 *  login shell names a Claude Code a run may put on PATH
 *  (claudeFolderForPath), cleared by one whose login shell says plainly "not
 *  found" (or that runs on Windows and finds none), and kept through any
 *  other answer while a file is still there. A run off Windows that finds its
 *  file gone forgets it (claudeKeptOffWindows). Null before any probe has set
 *  it. Read by the runs off Windows (claudeFoundByLastProbe). */
let lastFound: string | null = null

export function probeClaudeCli(): Promise<ClaudeCliProbe> {
  if (inFlight) return inFlight
  const run = runProbe().then(
    (result) => { inFlight = null; keepFoundPath(result); return result },
    // A probe that rejects leaves the kept path as it is.
    (err) => { inFlight = null; throw err },
  )
  inFlight = run
  return run
}

/** lastFound after a probe's answer, from what its login shell said
 *  (loginShellAnswers). A Claude Code it named that a run may put on PATH
 *  (claudeFolderForPath): that path. Its plain "not found": null. Anything
 *  else (no answer to go by, or a name that is no such path, such as an
 *  alias) keeps the path set before, while a file is still there. That check
 *  runs after the probe has settled and holds nothing (a stat that hangs
 *  leaves the path as it is); an error other than "no such file" keeps it. A
 *  fish or PowerShell user whose login shell gives no PATH in time, and whose
 *  sh-family login shell then says "not found", loses the kept path: that
 *  answer is the one taken. Not checked: who owns the file or its folder. A
 *  kept folder that was deleted and made again by another user, under a shared
 *  parent anyone may write to (a sticky one such as /tmp), is still used while
 *  a file named claude is there. On Windows (nothing recorded) it is the path
 *  found or null, as before, and nothing on Windows reads it. Never throws. */
function keepFoundPath(result: ClaudeCliProbe): void {
  const said = loginShellAnswers.get(result)
  if (said === undefined) { lastFound = result.installed && result.path ? result.path : null; return }
  if (said === 'miss') { lastFound = null; return }
  if (said !== 'none' && claudeFolderForPath(said.found) !== null) { lastFound = said.found; return }
  const kept = lastFound
  if (!kept) return
  try {
    isRegularFileAsync(kept).then((still) => { if (!still && lastFound === kept) lastFound = null }, () => { /* kept */ })
  } catch { /* kept */ }
}

/** For the runs off Windows (claudeKeptOffWindows): the Claude Code a probe
 *  found and that is still kept (lastFound: null when none has found one, or
 *  the last answer was a plain "not found"). Synchronous; starts nothing. */
export function claudeFoundByLastProbe(): string | null {
  return lastFound
}

/** The probe under way, or null (claudeProgramOffWindows; a test seam too). */
export function claudeProbeInFlight(): Promise<ClaudeCliProbe> | null {
  return inFlight
}

/** Test seam: drop a probe still in flight, and the last answer, so cases cannot bleed into each other. */
export function _resetClaudeCliProbeForTest(): void {
  inFlight = null
  lastFound = null
}

/** Off Windows, for a user whose login shell is not of the sh family (fish
 *  and PowerShell 7.3 or later report it; another such shell may report
 *  none): the PATH that shell builds, and the Claude Code found in it (null
 *  when it is in none of its absolute folders). A Claude session's launcher
 *  is a sh-family shell
 *  (shFamilyLoginShell), so it carries this PATH and names this Claude Code
 *  (providers/claude/spawn.ts), and the CLI checks ask the same question. */
export interface ClaudeInLoginShellPath {
  path: string
  claude: string | null
}

/** What claudeInLoginShellPathAsync answers: the PATH and the Claude Code in
 *  it; `{ path: null, claude: null }` when the shell ANSWERED and no PATH came
 *  of it (it exited with a status, or printed no PATH the app can read); null
 *  when it gave NO answer (stopped at its limit, or did not start) or is of the
 *  sh family. The CLI check tells the two apart: a which that misses after an
 *  answer is a real not-found, after no answer it is no answer to go by. */
export type ClaudeInLoginShellLook = ClaudeInLoginShellPath | { path: null; claude: null }

/** What a launch reads of a look: an answer with no PATH in it is none. */
function pathOfLook(look: ClaudeInLoginShellLook | null): ClaudeInLoginShellPath | null {
  return look && look.path !== null ? look : null
}

/** The last answer, for the login shell and the PATH it was asked under;
 *  `answer` null when that shell gave none. */
let lastLoginShellAnswer: { key: string; answer: ClaudeInLoginShellLook | null; at: number } | null = null

function loginShellAnswerKey(shell: string, env: NodeJS.ProcessEnv): string {
  return `${shell}\0${env.PATH ?? ''}`
}

/** The question under way, by the login shell and PATH it was asked for: one
 *  at a time, so a shell that is slow to start is asked once, not once more by
 *  each caller (several tabs restored together, a launch and the CLI check)
 *  while it works. Every caller of claudeInLoginShellPathAsync joins it. */
let loginShellLookInFlight: { key: string; run: Promise<ClaudeInLoginShellLook | null> } | null = null

/** The user's login shell's PATH and the Claude Code in it, asked off the
 *  event loop. Null when the login shell is of the sh family (or on Windows) or
 *  gave NO answer (stopped at its limit, did not start); `{ path: null,
 *  claude: null }` when it answered with no PATH (ClaudeInLoginShellLook). The
 *  answer is kept for recentClaudeInLoginShellPath. A caller asking while the
 *  same question is under way joins it. */
export function claudeInLoginShellPathAsync(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = os.platform(),
  now: () => number = Date.now,
): Promise<ClaudeInLoginShellLook | null> {
  const shell = loginShellWithOwnPath(env, platform)
  if (!shell) return Promise.resolve(null)
  const key = loginShellAnswerKey(shell, env)
  if (loginShellLookInFlight?.key === key) return loginShellLookInFlight.run
  const run: Promise<ClaudeInLoginShellLook | null> = (async () => {
    const read = await loginShellPathReadAsync(shell, env)
    const answer: ClaudeInLoginShellLook | null = read.outcome === 'path'
      ? { path: read.path, claude: await findOnPosixPathAsync('claude', read.path) }
      : read.outcome === 'none' ? { path: null, claude: null } : null
    lastLoginShellAnswer = { key, answer, at: now() }
    return answer
  })().finally(() => { if (loginShellLookInFlight?.run === run) loginShellLookInFlight = null })
  loginShellLookInFlight = { key, run }
  return run
}

/** The answer claudeInLoginShellPathAsync (or a launch) got less than
 *  CLAUDE_LOOKUP_REUSE_MS ago for the same login shell and PATH: the answer,
 *  null when that shell gave none or answered with no PATH (a launch reads
 *  both as none), undefined when there is no recent one (or the login shell is
 *  of the sh family). Synchronous; starts no process. */
export function recentClaudeInLoginShellPath(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = os.platform(),
  now: () => number = Date.now,
): ClaudeInLoginShellPath | null | undefined {
  const shell = loginShellWithOwnPath(env, platform)
  if (!shell || !lastLoginShellAnswer || lastLoginShellAnswer.key !== loginShellAnswerKey(shell, env)) return undefined
  const age = now() - lastLoginShellAnswer.at
  return age >= 0 && age < CLAUDE_LOOKUP_REUSE_MS ? pathOfLook(lastLoginShellAnswer.answer) : undefined
}

/** For the session launch, which cannot wait: the recent answer, else none
 *  (2.1.3-beta.5). The login shell is never asked in place: that held the
 *  whole main process for as long as its start-up files took (up to 3 s).
 *  A launch is held for the question first, asked off the event loop
 *  (providers/claude/launch-walk.ts), so this normally has the answer; one asked at the
 *  moment the answer ran out starts the question for the next launch, and
 *  names no Claude Code: its launcher is then a login shell that builds its
 *  own PATH, as for a user of an sh-family shell (providers/claude/spawn.ts).
 *  The answer, or that the shell gave none, is kept. Null as
 *  claudeInLoginShellPathAsync. */
export function claudeInLoginShellPathForLaunch(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = os.platform(),
  now: () => number = Date.now,
): ClaudeInLoginShellPath | null {
  const shell = loginShellWithOwnPath(env, platform)
  if (!shell) return null
  const recent = recentClaudeInLoginShellPath(env, platform, now)
  if (recent !== undefined) return recent
  // Joins the question under way, or starts it; the answer is read by the next launch.
  claudeInLoginShellPathAsync(env, platform, now).catch(() => { /* no answer is kept */ })
  return null
}

/** Test seam: forget the last login-shell answer, and the question in flight
 *  (one still running lands its answer when it ends). */
export function _resetClaudeLoginShellLookupForTest(): void {
  lastLoginShellAnswer = null
  loginShellLookInFlight = null
}

/** What a run off Windows that finds no Claude Code says. */
export const CLAUDE_NOT_IN_LOGIN_FOLDERS = 'Claude Code was not found in the folders your login shell names. Install it, or add its folder to PATH, then try again.'

/** How long a run off Windows with no Claude Code known waits for the lookup
 *  of it (claudeProgramOffWindows: the file questions of the folders it looks
 *  in, and the CLI probe) before it goes on without an answer.
 *  25 s, for two reasons. A probe whose processes end on their timeouts
 *  answers within it, each step at most 8 s: a login shell is killed at its
 *  limit (login-shell.ts, SIGKILL) and `which` is sent SIGTERM at its own
 *  (probeOnce), about 16 s for a sh-family login shell and then `which`,
 *  about 24 s when a fish or PowerShell login shell is asked for its PATH
 *  first, counted from the probe's start, which may have come before the run
 *  joined it. A step whose process still has not ended settles 1 s later, so
 *  such a probe can run a little longer, and a file question in a folder that
 *  does not answer has no timer at all: the bound keeps the run from waiting
 *  on either. And it keeps a headless run's whole start inside the consumer
 *  ref's grace
 *  (claude-headless.ts HEADLESS_CONSUMER_GRACE_MS, 60 s; the ref is taken
 *  before every wait and lives for timeoutMs plus that grace): the refresh
 *  wait (its request's 10 s socket timeout), then the project gate (3 s), then
 *  this 25 s comes to 38 s. */
const PROBE_WAIT_MS = 25_000
let probeWaitMs = PROBE_WAIT_MS

/** Test seam: the lookup's bound (null puts PROBE_WAIT_MS back). */
export function _setProbeWaitForTest(ms: number | null): void {
  probeWaitMs = ms ?? PROBE_WAIT_MS
}

/** Off Windows: `env` with the folder of the Claude Code a run starts
 *  (`claudePath`) first on PATH, when PATH does not already name it. A macOS
 *  app opened from the Dock or Finder gets launchd's PATH, which has neither
 *  Homebrew nor ~/.local/bin. It goes first, so the programs the run starts by
 *  name are looked for in that folder first too. The folder is the one the
 *  program was named in, not a link's target. `env` itself comes back for a
 *  path a run may not put on PATH (claudeFolderForPath) and for no PATH or an
 *  empty one. */
export function withClaudeFolderOnPath(env: Record<string, string>, claudePath: string | null): Record<string, string> {
  const folder = claudeFolderForPath(claudePath)
  return folder ? withPathFolders(env, [folder]) : env
}

/** `env` for the Claude Code the app starts itself off Windows, by the full
 *  path `claude`: PATH kept to absolute folders (the system's own when it has
 *  none), that program's folder first when PATH lacks it
 *  (withClaudeFolderOnPath), and the other folders of the login shell's PATH
 *  behind (withLoginShellFolders), so an npm claude finds its node. */
export function claudeRunEnvOffWindows(env: Record<string, string>, claude: string, platform: NodeJS.Platform = process.platform): Record<string, string> {
  const absolute = { ...env, PATH: absolutePosixPathEntries(env.PATH ?? '') ?? '/usr/bin:/bin' }
  return withLoginShellFolders(withClaudeFolderOnPath(absolute, claude), platform)
}

/** The Claude Code already known off Windows and still there: what the login
 *  shell last answered (a fish or PowerShell user), what the CLI probes kept,
 *  or what the last lookup found in its installer's folder. Each is asked for
 *  before it is named, off the event loop; one whose file is gone is forgotten,
 *  so that it is looked for again. Starts no process. */
async function claudeKeptOffWindows(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): Promise<string | null> {
  for (const known of [recentClaudeInLoginShellPath(env, platform)?.claude, claudeFoundByLastProbe(), installedPathOf('claude')]) {
    if (!known) continue
    if (await findOnPosixPathAsync('claude', posix.dirname(known))) return known
    forgetKeptClaude(known)
  }
  return null
}

function forgetKeptClaude(gone: string): void {
  if (lastFound === gone) lastFound = null
  if (lastLoginShellAnswer?.answer?.claude === gone) lastLoginShellAnswer = null
  if (installedPathOf('claude') === gone) keepInstallFolderAnswer('claude', null)
}

/** `look`'s answer, or null once probeWaitMs has passed or `signal` aborts
 *  (at once when it has). The timer and the abort listener are removed then;
 *  `look` itself goes on, and is told it is over, so that it starts no probe.
 *  Never rejects. */
function lookedWithin(look: (over: () => boolean) => Promise<string | null>, signal: AbortSignal | undefined): Promise<string | null> {
  if (signal?.aborted) return Promise.resolve(null)
  return new Promise((resolve) => {
    let over = false
    const settle = (found: string | null): void => {
      if (over) return
      over = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', aborted)
      resolve(found)
    }
    const aborted = (): void => settle(null)
    const timer = setTimeout(() => {
      logInfo(`[setup] The lookup of Claude Code gave no answer within ${probeWaitMs / 1000}s; going on without it`)
      settle(null)
    }, probeWaitMs)
    signal?.addEventListener('abort', aborted, { once: true })
    look(() => over).then(settle, () => settle(null))
  })
}

/** The full path of Claude Code off Windows, for a run the app starts with no
 *  shell: the one already known and still there (claudeKeptOffWindows), else
 *  the one a CLI probe under way names, else the first in an absolute folder
 *  of the kept login shell's PATH or of `env`'s, else what a new CLI probe
 *  finds. A probe under way is waited for before PATH is searched, so a run
 *  that comes early starts the one later runs start. No new probe begins once
 *  the app is quitting (quit-hold.ts). The whole lookup is waited for at most
 *  PROBE_WAIT_MS. Never a name, and never an answer of `which`. Null when none
 *  knows it in that time, and at once when `signal` aborts. */
export async function claudeProgramOffWindows(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform, signal?: AbortSignal): Promise<string | null> {
  const search = async (): Promise<string | null> =>
    await claudeKeptOffWindows(env, platform) ?? await findOnPosixPathAsync('claude', [keptLoginShellPath(), env.PATH].filter(Boolean).join(':'))
  return lookedWithin(async (over) => {
    const kept = await claudeKeptOffWindows(env, platform)
    if (kept || over()) return kept
    const underWay = claudeProbeInFlight()
    if (underWay) {
      await underWay.then(() => {}, () => {})
      return over() ? null : search()
    }
    const found = await search()
    if (found || over()) return found
    const held = quitHold<string | null>('the lookup of Claude Code')
    if (held) return held
    await probeClaudeCli().then(() => {}, () => {})
    return over() ? null : search()
  }, signal)
}
