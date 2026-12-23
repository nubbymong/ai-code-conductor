import * as os from 'os'
import { z } from 'zod'
import * as fs from 'fs'
import * as path from 'path'
import { execFile } from 'child_process'
import { getResourcesDirectory, getDataDirectory } from '../../ipc/setup-handlers'
import type { SpawnOptions, ProviderSpawnCommand, PickFolderIdentity } from '../types'
import { getConductorMcpPort, issueMcpSessionToken } from '../../conductor-mcp-server'
import { codexConductorToolFlags, codexDaemonAutoStartOffArgs, codexLeadingFlags, codexLoopbackToolEntries, codexResumeRights, codexWindowsSandboxChoice, type CodexWindowsSandbox } from './session-flags'
import { getConfigDir } from '../../config-manager'
import { readConductorToolSwitches } from '../../conductor-tools-switch'
import { colorFgBgValue } from '../host-color-scheme'
import { windowsFolderAsRun, windowsPathFolderIsFullyQualified } from '../windows-path-names'
import { codexShellEnv, CMD_UNSAFE_PATH_RE } from './cli-runner'
import { codexStartOf } from './codex-start'
import { CODEX_CONVERSATION_ID_RE, codexFolderIdentity, resolveCodexResume } from './rollout-lookup'
import { codexHookCommand, codexHookConfigArgs, codexPlainWrapperDir, codexLocalAppData, verifyPlainCodexHookWrapper, CODEX_HOOK_FILE_ENV, CODEX_HOOK_SCRIPT, CODEX_HOOK_STALE_MS, CODEX_HOOK_WRAPPER } from './hooks'
import { HOOK_MODE_ENV } from '../../session-helper/protocol'
import { codexExtraArgsProblem, codexExtraArgWords, EXTRA_ARGS_MAX, EXTRA_ARGS_CHARSET_RE } from '../../../shared/extra-args'
import { CODEX_MODEL_MAX, CODEX_MODEL_RE, CODEX_EFFORTS, CODEX_PRESETS } from '../../sanitize-restored-spawn-options'
import { defineSpawnPart } from '../spawn-part'
import type { CodexOptions } from '../../../shared/types'
// 2.1.3-beta.25: moved to session-flags.ts unchanged; named here as before.
export { CONDUCTOR_TOOL_TIMEOUT_SEC, CODEX_DAEMON_AUTO_START_OFF, codexDaemonAutoStartOffArgs, CODEX_PREALLOWED_TOOLS, codexToolApprovalArg } from './session-flags'
// CXSB (2.1.3-beta.35): the Windows sandbox choice, named here beside the launch.
export { codexWindowsSandboxChoice, codexWindowsSandboxArgs } from './session-flags'
import { logInfo, logWarn } from '../../debug-logger'
import { isPlainScriptFile, isRealScriptFolder, deployFailedThisRun } from '../../script-deploy'
import { checkDeployedScript, scriptFolderRefusal } from '../../script-folders'
import { defaultLoginShell, findOnPosixPath, loginShellRun } from '../../login-shell'
import { oneFileCannotBeRead, pathWalkDeadline, sharedFileLook, type PathWalkDeadline } from '../../windows-programs'

/** The two forms a Codex install puts on PATH on Windows: `listed`, the ones
 *  PATHEXT lists, in its order (Windows' own default when it is unset), as a
 *  terminal tries them within one folder; `unlisted`, the rest, looked for
 *  only once no PATH folder held a listed one (review B-S2), so an install a
 *  custom PATHEXT leaves out is still found, and never wins over a listed
 *  form later in PATH. */
export function codexWindowsForms(pathExt: string | undefined): { listed: string[]; unlisted: string[] } {
  const exts = (pathExt ?? '.COM;.EXE;.BAT;.CMD;.VBS;.VBE;.JS;.JSE;.WSF;.WSH;.MSC')
    .split(';').map((e) => e.trim().toLowerCase())
  const forms = ['.exe', '.cmd']
  const known = exts.filter((e, i) => forms.includes(e) && exts.indexOf(e) === i)
  return {
    listed: known.map((ext) => `codex${ext}`),
    unlisted: forms.filter((f) => !known.includes(f)).map((ext) => `codex${ext}`),
  }
}

/** A folder named as Windows names it when it starts a program from it
 *  (review B-S11): in a path that goes on below it, a name that ends in one
 *  dot after another character loses that dot (`C:\tools.` and
 *  `C:\tools.\bin` are `C:\tools` and `C:\tools\bin`), while a name ending in
 *  a space, or in two dots, is kept as it is spelled; a share's own two names
 *  are kept. `.` and `..` steps are folded when the candidate is joined
 *  (path.win32). Node reads every name as it is spelled, so without this the
 *  lookup would read another folder than the one a terminal runs from. */
export const codexWindowsFolderAsRun: (dir: string) => string = windowsFolderAsRun

/** PATH's folders as the lookup reads them: `;`-separated, a quoted entry
 *  without its quotes, and only fully qualified PATH folders (a drive or a
 *  share, as a terminal reads them; windowsPathFolderIsFullyQualified, review
 *  B-S10) are read, each named as Windows names it (codexWindowsFolderAsRun).
 *  A folder that does not answer (a share
 *  that is offline) is asked nothing more in a lookup once it has failed
 *  (resolveCodexBinary). */
export function codexWindowsPathFolders(pathVar: string | undefined): string[] {
  const out: string[] = []
  for (const raw of (pathVar ?? '').split(';')) {
    let dir = raw.trim()
    if (dir.length >= 2 && dir.startsWith('"') && dir.endsWith('"')) dir = dir.slice(1, -1).trim()
    if (windowsPathFolderIsFullyQualified(dir)) out.push(codexWindowsFolderAsRun(dir))
  }
  return out
}

/** A variable from an environment, by Windows's case-insensitive names. */
function winEnvValue(env: Readonly<Record<string, string | undefined>>, name: string): string | undefined {
  const key = Object.keys(env).find((k) => k.toUpperCase() === name)
  return key ? env[key] : undefined
}

/** The last answer the login shell gave to "where is codex" (macOS and Linux),
 *  by the shell and PATH it was asked under; `found` null when it named none.
 *  Kept by resolveCodexBinaryAsync, read by resolveCodexBinary. */
let keptPosixCodex: { key: string; found: { cmd: string; args: string[] } | null } | null = null

function posixCodexKey(run: { file: string; env: NodeJS.ProcessEnv }): string {
  return `${run.file}\0${run.env.PATH ?? ''}`
}

/** The kept answer for this lookup's login shell and PATH, or null. */
function keptPosixCodexAnswer(lookup: CodexBinaryLookup): { cmd: string; args: string[] } | null {
  const run = codexLoginShellQuestion(lookup)
  return keptPosixCodex && keptPosixCodex.key === posixCodexKey(run) ? keptPosixCodex.found : null
}

/** What one look at a candidate found: a regular file, nothing there, or a
 *  folder that could not be reached (asked nothing more in that lookup). */
export type CodexCandidateStat = 'file' | 'none' | 'unreachable'

export interface CodexBinaryLookup {
  /** Default: this machine's. */
  platform?: NodeJS.Platform
  /** Default: this process's environment (Windows: its PATH and PATHEXT;
   *  macOS and Linux: its SHELL, and the environment the login shell is
   *  started with). */
  env?: Readonly<Record<string, string | undefined>>
  /** Whether a regular file is there (links followed as a terminal follows
   *  them). Default: statFile. */
  isFile?: (p: string) => boolean
  /** The same, telling a folder that could not be reached from one that holds
   *  nothing (default: the disk). */
  statFile?: (p: string) => CodexCandidateStat
}

/** `none` for an answer that says the file is not there (or is not a file),
 *  and for a failure known to be about this one file (windows-programs.ts
 *  oneFileCannotBeRead): access to it is denied, or it is in use while an
 *  update replaces it. That passes the one file, and the walk still asks the
 *  folder for its other form. `unreachable` for anything else -- a drive
 *  that did not answer, whatever reason its file test ends with -- so the
 *  walk asks that folder nothing more (the precedent: claude-cli-version.ts
 *  findClaudeOnWindowsPath). This walk is made in place, with no time limit
 *  of its own: a folder that is down costs it one wait, not one for each
 *  form. */
const diskStat = (p: string): CodexCandidateStat => {
  try {
    return fs.statSync(p).isFile() ? 'file' : 'none'
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code
    if (code === 'ENOENT' || code === 'ENOTDIR') return 'none'
    return oneFileCannotBeRead(err) ? 'none' : 'unreachable'
  }
}

export function resolveCodexBinary(lookup: CodexBinaryLookup = {}): { cmd: string; args: string[] } | null {
  if ((lookup.platform ?? os.platform()) !== 'win32') {
    // macOS and Linux (2.1.3-beta.5): the login shell is never asked in place
    // (execFileSync held the whole main process for as long as its start-up
    // files took, up to 8 s). The answer the question made off the main
    // thread last got (resolveCodexBinaryAsync, which the CLI check asks) is
    // the answer here, and none until it has got one.
    return keptPosixCodexAnswer(lookup)
  }
  // Windows (owner, 2026-10-04): PATH order wins, as a terminal finds it.
  // The first PATH folder holding codex.exe or codex.cmd gives it, and within
  // one folder PATHEXT's order decides; a form PATHEXT does not list is looked
  // for in a second pass, once no folder held a listed one. Read in this
  // process with no shell and no process started, from the folders
  // codexWindowsPathFolders reads, each asked nothing more in this lookup
  // once it could not be reached.
  const env = lookup.env ?? process.env
  const isFile = lookup.isFile
  const stat: (p: string) => CodexCandidateStat = lookup.statFile ?? (isFile ? (p) => (isFile(p) ? 'file' : 'none') : diskStat)
  const { listed, unlisted } = codexWindowsForms(winEnvValue(env, 'PATHEXT'))
  const folders = codexWindowsPathFolders(winEnvValue(env, 'PATH'))
  const unreachable = new Set<string>()
  for (const forms of [listed, unlisted]) {
    for (const dir of folders) {
      if (unreachable.has(dir)) continue
      for (const name of forms) {
        const candidate = path.win32.join(dir, name)
        const found = stat(candidate)
        if (found === 'file') return { cmd: candidate, args: [] }
        if (found === 'unreachable') {
          unreachable.add(dir)
          break
        }
      }
    }
  }
  return null
}

/** How the login shell is asked where the program is, on macOS and Linux:
 *  the user's login shell (login-shell.ts defaultLoginShell, read from the
 *  lookup's environment), started itself with an argument list, in the home
 *  folder, with that environment (login-shell.ts loginShellRun). One form
 *  for the lookup made in place and the one made off the main thread. */
function codexLoginShellQuestion(lookup: { platform?: NodeJS.Platform; env?: Readonly<Record<string, string | undefined>> }): ReturnType<typeof loginShellRun> {
  const env = (lookup.env ?? process.env) as NodeJS.ProcessEnv
  return loginShellRun(defaultLoginShell(env, lookup.platform ?? os.platform()), 'which codex', env)
}

/** What the login shell's answer to `which codex` names: the last line that
 *  is an absolute path, or null. One reading for the lookup made in place
 *  and the one made off the main thread. */
function codexFromLoginShell(out: string): { cmd: string; args: string[] } | null {
  const resolved = out.trim().split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('/')).pop()
  return resolved ? { cmd: resolved, args: [] } : null
}

export interface CodexBinaryLookupAsync {
  /** Default: this machine's. */
  platform?: NodeJS.Platform
  /** Default: this process's environment (Windows: its PATH and PATHEXT;
   *  macOS and Linux: its SHELL, and the environment the login shell is
   *  started with). */
  env?: Readonly<Record<string, string | undefined>>
  /** What one look at a candidate found. Default: diskStat's reading, off
   *  the main thread, through the shared file test (windows-programs.ts
   *  sharedFileLook): one test at a time in a folder across every walk of
   *  PATH the app makes off the event loop, so a share that is down holds
   *  one thread for all of them, with the deadline of the walk that asks. */
  statFile?: (p: string) => Promise<CodexCandidateStat>
}

/**
 * resolveCodexBinary's lookup, made off the main thread: the same folders,
 * the same two passes and the same answer, for a caller that can wait. The
 * CLI check asks this way (discovery, at start-up and at each later check),
 * so a PATH folder on a share that does not answer, or a login shell that is
 * slow to start, no longer holds the main process while the app starts.
 *
 * Windows: the walk above, one file test at a time through the shared file
 * test. macOS and Linux: the same question put to the same login shell, not
 * waited for in place; nothing is typed into that shell, so its input ends
 * at once, as with the question asked in place.
 *
 * The check made just before a sign-in, a launch, a usage read or a model
 * list read asks this way too, and waits for the answer (discovery.ts
 * verifyCodexExecutable).
 */
export async function resolveCodexBinaryAsync(lookup: CodexBinaryLookupAsync = {}): Promise<{ cmd: string; args: string[] } | null> {
  if ((lookup.platform ?? os.platform()) !== 'win32') {
    return new Promise((resolve) => {
      try {
        const run = codexLoginShellQuestion(lookup)
        const child = execFile(run.file, run.args, { cwd: run.cwd, env: run.env, encoding: 'utf-8', timeout: 8000, windowsHide: true }, (err, stdout) => {
          let found: { cmd: string; args: string[] } | null = null
          try { found = err ? null : codexFromLoginShell(String(stdout ?? '')) } catch { /* no answer */ }
          // Kept for resolveCodexBinary (2.1.3-beta.5), which asks no process.
          keptPosixCodex = { key: posixCodexKey(run), found }
          resolve(found)
        })
        try { child?.stdin?.end() } catch { /* already closed */ }
      } catch {
        resolve(null)
      }
    })
  }
  const env = lookup.env ?? process.env
  const deadline = lookup.statFile ? null : pathWalkDeadline()
  const stat = lookup.statFile ?? sharedFileLook(deadline as PathWalkDeadline)
  try {
    const { listed, unlisted } = codexWindowsForms(winEnvValue(env, 'PATHEXT'))
    const folders = codexWindowsPathFolders(winEnvValue(env, 'PATH'))
    const unreachable = new Set<string>()
    for (const forms of [listed, unlisted]) {
      for (const dir of folders) {
        if (unreachable.has(dir)) continue
        for (const name of forms) {
          const candidate = path.win32.join(dir, name)
          const found = await stat(candidate)
          if (found === 'file') return { cmd: candidate, args: [] }
          if (found === 'unreachable') {
            unreachable.add(dir)
            break
          }
        }
      }
    }
    return null
  } finally {
    // The walk has ended: its timer is dropped with it.
    deadline?.clear()
  }
}

/** Where the resume picker's node is looked for (tests pass their own). */
export interface NodeExeLookup {
  /** Default: this machine's. */
  platform?: NodeJS.Platform
  /** Default: this process's environment (Windows: its PATH). */
  env?: Readonly<Record<string, string | undefined>>
  /** What one look at a candidate found (default: the disk). */
  statFile?: (p: string) => CodexCandidateStat
}

/**
 * The node the resume picker runs on, by full path. Bare 'node' fails under
 * node-pty / ConPTY because Windows PTY spawn does NOT consult PATH the
 * same way child_process.spawn does -- it throws synchronously with
 * "File not found:" before any onExit/onData handler can fire (verified
 * empirically against the pinned node-pty version).
 *
 * Windows: the first of PATH's fully qualified folders holding node.exe, in
 * PATH's order (codexWindowsPathFolders: a relative entry, and so the
 * current folder, is never searched), read in this process with no shell and
 * no process started; a folder that does not answer is asked nothing more in
 * that lookup (as resolveCodexBinary). Kept for later lookups under the same
 * PATH. None found: null, never the bare name, which would be looked up
 * outside the folders PATH names in full; the launch then skips the resume
 * list (pickerNodeFor).
 *
 * macOS and Linux: bare 'node' works under a PTY (execvp looks PATH up), but
 * an app started from Finder or the Dock has launchd's minimal PATH, so the
 * absolute path comes from a login shell; cached on the first that answers.
 */
let cachedNodeExe: string | null = null
let cachedWindowsNodeExe: { pathVar: string; exe: string } | null = null
export function resolveNodeExe(lookup: NodeExeLookup = {}): string | null {
  if ((lookup.platform ?? os.platform()) !== 'win32') {
    // Same launchd-minimal-PATH hazard as resolveCodexBinary: the absolute
    // node path comes from a login shell so PTY execvp doesn't depend on
    // the GUI app's inherited PATH. 2.1.3-beta.5: the shell is never asked in
    // place (execSync held the whole main process for as long as its
    // start-up files took, up to 8 s): the answer warmNodeExeOnPosix kept,
    // which a launch that opens the resume list waits for first
    // (ipc/pty-handlers.ts); the bare 'node' until there is one.
    return cachedNodeExe ?? 'node'
  }
  const pathVar = winEnvValue(lookup.env ?? process.env, 'PATH') ?? ''
  if (cachedWindowsNodeExe && cachedWindowsNodeExe.pathVar === pathVar) return cachedWindowsNodeExe.exe
  const stat = lookup.statFile ?? diskStat
  const unreachable = new Set<string>()
  for (const dir of codexWindowsPathFolders(pathVar)) {
    if (unreachable.has(dir)) continue
    const candidate = path.win32.join(dir, 'node.exe')
    const found = stat(candidate)
    if (found === 'file') {
      cachedWindowsNodeExe = { pathVar, exe: candidate }
      return candidate
    }
    if (found === 'unreachable') unreachable.add(dir)
  }
  return null
}

/**
 * The node a launch's resume list can run on, with `env` (the launch's own
 * environment), or null when there is none, and the session starts Codex
 * directly. resolveNodeExe's answer, except off Windows when the login shell
 * named no node: the PTY then starts the bare name, which execvp looks up in
 * `env`'s PATH only, so a PATH with no node in its absolute folders
 * (findOnPosixPath) gives none.
 */
export function pickerNodeFor(env: Readonly<Record<string, string | undefined>>, platform: NodeJS.Platform = process.platform): string | null {
  const exe = resolveNodeExe({ env, platform })
  if (exe !== 'node' || platform === 'win32') return exe
  return findOnPosixPath('node', env.PATH ?? '') ? exe : null
}

/** What the log says when a launch through the resume list starts Codex
 *  directly because no node was found to run the list. */
export const CODEX_RESUME_LIST_SKIPPED_NO_NODE = 'Node.js was not found, so the resume list was skipped and Codex starts directly'

/** The folder a launch through the resume list makes in the system's temp
 *  folder for the list's pick file (P3.5; below, in the builder): its name
 *  starts with this, and the session's watcher removes it, with the file, when
 *  the session ends (telemetry.ts). */
export const CODEX_PICK_DIR_PREFIX = 'ccc-codex-pick-'
/** The pick file's name in that folder. */
export const CODEX_PICK_FILE_NAME = 'pick.json'
/** The pick file's staging names (the list's writePick, scripts/lib). */
const PICK_STAGING_RE = /^pick\.json\.[0-9a-f]{16}\.tmp$/
/** How old a pick folder must be before a start removes it: the hook
 *  folders' bound (hooks.ts CODEX_HOOK_STALE_MS). A running session's watcher
 *  sets its folder's time to now every hour (telemetry.ts
 *  PICK_FOLDER_TOUCH_MS), so a folder this old is no running session's, in
 *  this copy of the app or another one sharing the temp folder. */
export const CODEX_PICK_STALE_MS = CODEX_HOOK_STALE_MS

/**
 * At start: remove the pick folders a run left in the
 * temp folder when it ended without its sessions' own end (a kill, a crash,
 * a quiet uninstall). Only a folder directly in `tmp` whose name starts with
 * CODEX_PICK_DIR_PREFIX, a real folder (never a link or junction), this
 * user's (where the platform keeps owners), older than `maxAgeMs`, and
 * empty or holding only the pick file and its staging files: each file
 * removed by name, then the folder, never recursively. Anything else there
 * keeps the folder whole. A session an app update kept running keeps its
 * pick folder (the release stops its watcher with
 * keepPickFolder), and the provider's removeSessionPickFolder removes it
 * once the session is kept no longer.
 * Answers how many were removed. Never throws.
 */
export function sweepStaleCodexPickFolders(tmp: string = os.tmpdir(), now: number = Date.now(), maxAgeMs: number = CODEX_PICK_STALE_MS): number {
  let removed = 0
  if (typeof tmp !== 'string' || !tmp || !path.isAbsolute(tmp)) return 0
  let names: string[]
  try { names = fs.readdirSync(tmp) } catch { return 0 }
  const uid = typeof process.getuid === 'function' ? process.getuid() : null
  for (const name of names) {
    if (!name.startsWith(CODEX_PICK_DIR_PREFIX)) continue
    const dir = path.join(tmp, name)
    // A real folder only: null for a link, a junction or anything else.
    const made = codexFolderIdentity(dir)
    if (!made) continue
    let st: fs.Stats
    try { st = fs.lstatSync(dir) } catch { continue }
    if (uid !== null && st.uid !== uid) continue
    if (now - st.mtimeMs < maxAgeMs) continue
    let inside: fs.Dirent[]
    try { inside = fs.readdirSync(dir, { withFileTypes: true }) } catch { continue }
    if (!inside.every((e) => e.isFile() && (e.name === CODEX_PICK_FILE_NAME || PICK_STAGING_RE.test(e.name)))) continue
    // Still the folder looked at, right before anything in it is removed.
    const still = codexFolderIdentity(dir)
    if (!still || still.id !== made.id || still.real !== made.real) continue
    for (const e of inside) {
      try { fs.unlinkSync(path.join(dir, e.name)) } catch { /* gone */ }
    }
    try { fs.rmdirSync(dir); removed++ } catch { /* not empty, or gone */ }
  }
  return removed
}

/** macOS and Linux (2.1.3-beta.5): ask the login shell where node is, off the
 *  main thread, and keep the answer for resolveNodeExe. One question at a
 *  time; nothing at all once an answer is kept, and nothing on Windows. A
 *  shell that named no node, or did not answer, leaves resolveNodeExe the
 *  bare name, as before. Never rejects. */
let nodeWarming: Promise<void> | null = null
export function warmNodeExeOnPosix(lookup: { platform?: NodeJS.Platform; env?: Readonly<Record<string, string | undefined>> } = {}): Promise<void> {
  const platform = lookup.platform ?? os.platform()
  if (platform === 'win32' || cachedNodeExe) return Promise.resolve()
  if (nodeWarming) return nodeWarming
  const warming: Promise<void> = new Promise<void>((resolve) => {
    try {
      const env = (lookup.env ?? process.env) as NodeJS.ProcessEnv
      const run = loginShellRun(defaultLoginShell(env, platform), 'which node', env)
      const child = execFile(run.file, run.args, { cwd: run.cwd, env: run.env, encoding: 'utf-8', timeout: 8000, windowsHide: true }, (err, stdout) => {
        try {
          const resolved = err ? undefined : String(stdout ?? '').trim().split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('/')).pop()
          if (resolved) cachedNodeExe = resolved
        } catch { /* no answer */ }
        resolve()
      })
      try { child?.stdin?.end() } catch { /* already closed */ }
    } catch {
      resolve()
    }
  }).finally(() => { if (nodeWarming === warming) nodeWarming = null })
  nodeWarming = warming
  return warming
}

/** Test-only: reset the node.exe resolution cache, and the kept answer about codex. */
export function __resetNodeExeCache(): void {
  cachedNodeExe = null
  cachedWindowsNodeExe = null
  nodeWarming = null
  keptPosixCodex = null
}

/**
 * Resolve the deployed `codex-resume-picker.js` path. Returns null when the
 * script is not deployed yet (first-boot race). Also null, with a warning in
 * the log, when what sits there, or at the helper lib the picker loads
 * (`scripts/lib/codex-resume-picker-lib.js`), is not a plain file with one
 * name that only this user can change (isPlainScriptFile: a directory, a
 * link or a hard link, whatever left it there, a deploy that failed
 * included; on macOS and Linux also a file that is not this user's or that
 * group or others may write to), or when the folder that lib
 * is loaded from (`scripts/lib`) is there but is not a real folder
 * (isRealScriptFolder: a directory that is not a link and resolves to its own
 * place), or when the picker, or its helper lib, is not in a scripts folder
 * made this user's alone in this run (script-folders.ts checkDeployedScript),
 * or when the lib folder is there but was not made this user's alone in this
 * run, with or without the helper lib in it (scriptFolderRefusal), or when
 * that folder is there with no helper lib in it because this run's deploy of
 * the lib failed (deployFailedThisRun: the picker, which always loads it,
 * would stop before Codex starts): the launch then starts Codex directly, as
 * when the picker is not deployed, and never runs that object.
 * Uses static import for `getResourcesDirectory` matching the existing project
 * convention (see `claude/statusline.ts`); unit tests intercept via
 * `vi.mock('../../ipc/setup-handlers', ...)`.
 */
export function getCodexResumePickerPath(): string | null {
  let resDir: string
  try {
    resDir = getResourcesDirectory()
  } catch { return null }
  if (!resDir) return null
  try {
    const scriptPath = path.join(resDir, 'scripts', 'codex-resume-picker.js')
    const libDir = path.join(resDir, 'scripts', 'lib')
    const libPath = path.join(libDir, 'codex-resume-picker-lib.js')
    const present = (p: string): boolean => {
      try { fs.lstatSync(p); return true } catch { return false }
    }
    const refused = [scriptPath, libDir, libPath].find((p) => present(p) && !(p === libDir ? isRealScriptFolder(p) : isPlainScriptFile(p)))
    if (refused) {
      const what = refused === libDir ? 'the scripts/lib folder in the resources folder is not a real folder' : `${path.basename(refused)} in the resources folder is not a plain file with one name that only this user can change`
      logWarn(`[codex-spawn] ${what}; the resume list is skipped and Codex starts directly`)
      return null
    }
    if (!present(scriptPath)) return null
    // What runs: the picker, and the helper lib it loads when there is one;
    // each only from a scripts folder made this user's alone in this run.
    // The picker always loads its helper lib, so a lib folder with no helper
    // lib in it because this run's deploy of the lib failed would stop the
    // launch: Codex then starts directly instead.
    const libThere = present(libDir)
    for (const p of [scriptPath, ...(libThere ? [libPath] : [])]) {
      const check = checkDeployedScript(p)
      if (check.ok) continue
      let why: string
      if (!check.absent) why = check.why
      else if (p === libPath && deployFailedThisRun(p)) why = `${path.basename(p)} in the resources folder could not be brought up to date this run`
      else continue
      logWarn(`[codex-spawn] ${why}; the resume list is skipped and Codex starts directly`)
      return null
    }
    // The picker loads its helper from the lib folder whatever that folder
    // holds, so a lib folder that is there must have passed this run's check
    // even when no helper lib is in it.
    const libFolder = libThere ? scriptFolderRefusal(libDir) : null
    if (libFolder) {
      logWarn(`[codex-spawn] the lib folder in the resources folder ${libFolder}; the resume list is skipped and Codex starts directly`)
      return null
    }
    return scriptPath
  } catch { /* ignore */ }
  return null
}

/** P3.10 round 1 (A5): the app's own data folder -- this install's (a dev
 *  build, the installed app and a test run each have their own) -- where the
 *  hook folders live (hooks.ts preparedCodexHookRoot); null when unknown. */
export function codexHookDataDir(): string | null {
  try { return getDataDirectory() || null } catch { return null }
}

/** P3.10 round 1 (V2): the picker's variable naming the conversations other
 *  open tabs of this app are on (comma-separated ids), and how many it
 *  carries at most. */
export const CODEX_OPEN_ELSEWHERE_ENV = 'CCC_CODEX_OPEN_ELSEWHERE'
/** What the resume picker adds to a conversation it resumes, as a JSON list
 *  (scripts/lib/codex-resume-picker-lib.js resumeWords reads it). */
export const CODEX_RESUME_WORDS_ENV = 'CCC_CODEX_RESUME_WORDS'
/** What the resume picker puts before every argument of the Codex it starts
 *  (codex-start.ts: node's script for an npm install), as a JSON list. */
export const CODEX_LEAD_ARGS_ENV = 'CCC_CODEX_EXECUTABLE_ARGS'
export const CODEX_OPEN_ELSEWHERE_MAX = 64

/** A value that must reach cmd.exe exactly as written holds no control character. */
const hasControl = (s: string): boolean => [...s].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
/** The shim's path is quoted on the line, but cmd.exe still expands `%` inside
 *  quotes and the npm shim re-reads its own path (`%~dp0`): the characters
 *  refused there are cli-runner's CMD_UNSAFE_PATH_RE (shared with the hook
 *  wrapper's route, P3.10 round 1). */
/** Arguments go unquoted (none needs quoting): any character cmd.exe gives a
 *  meaning, and any whitespace, is refused. */
const CMD_UNSAFE_ARG_RE = /["%&^|<>!()\s]/
/** A drive or a share, never `\x`, `\\?\` or `\\.\` (as cli-runner). */
const WIN_ABSOLUTE_RE = /^([A-Za-z]:\\|\\\\[^\\?.][^\\]*\\[^\\]+\\)/

/** A .cmd/.bat shim runs through cmd.exe named by ABSOLUTE path -- ComSpec or
 *  SystemRoot as the parent spells them (Windows names are case-insensitive),
 *  never a PATH lookup -- with AutoRun and delayed expansion off, in the `/s`
 *  form: cmd.exe strips exactly the outer pair of quotes and runs
 *  `"<shim>" <args>`, whatever the shim's path holds (spaces, parentheses).
 *  The line goes to node-pty VERBATIM: its per-argument quoting would escape
 *  the inner quotes. Throws when the path or an argument cannot pass through
 *  unchanged. The same line cli-runner's `codexCommandLine` builds for
 *  discovery and sign-in; mirrored by `launchTarget` in
 *  scripts/lib/codex-resume-picker-lib.js. */
export function codexCmdExeTarget(shim: string, args: readonly string[], env: Readonly<Record<string, string | undefined>>): { cmd: string; commandLine: string } {
  const shell = codexShellEnv(env, 'win32')
  const usable = (p: string | undefined): p is string =>
    typeof p === 'string' && WIN_ABSOLUTE_RE.test(p) && /[\\/]cmd\.exe$/i.test(p) && !CMD_UNSAFE_PATH_RE.test(p) && !hasControl(p)
  const system32 = shell.SystemRoot ? path.win32.join(shell.SystemRoot, 'System32', 'cmd.exe') : undefined
  const cmd = usable(shell.ComSpec) ? shell.ComSpec : usable(system32) ? system32 : null
  if (!cmd) {
    throw new Error('Cannot start Codex: the Windows folder (SystemRoot) is not set to an absolute path.')
  }
  if (!WIN_ABSOLUTE_RE.test(shim) || /[. ]$/.test(shim) || CMD_UNSAFE_PATH_RE.test(shim) || hasControl(shim)
      || args.some((a) => a === '' || CMD_UNSAFE_ARG_RE.test(a) || hasControl(a))) {
    throw new Error('Cannot start Codex: its path or launch options contain characters cmd.exe would reinterpret.')
  }
  return { cmd, commandLine: `/d /v:off /s /c "${[`"${shim}"`, ...args].join(' ')}"` }
}

/** A folder cmd.exe cannot start in: a share or a device path (two leading
 *  slashes of either kind). A batch launcher is never started there. */
const CMD_EXE_NETWORK_FOLDER_RE = /^[\\/]{2}/
/** Why a launch through a batch launcher in such a folder is refused (the
 *  resume picker says the same, scripts/lib/codex-resume-picker-lib.js). An
 *  npm or pnpm install is not one (codex-start.ts). */
export const CODEX_NETWORK_FOLDER_REFUSAL = 'Cannot start Codex in a network folder through this codex.cmd or codex.bat: open the folder from a mapped drive letter, or install the standalone Codex.'

/** cmd.exe takes a command line under this many characters (its documented
 *  limit is 8,191 including the terminator). */
export const CMD_EXE_LINE_MAX = 8_191

/** Refuses, with the reason, a launch that would start a batch launcher
 *  through cmd.exe in a folder cmd.exe cannot start in. */
function refuseCmdExeNetworkFolder(viaCmdExe: boolean, folder: string | undefined): void {
  if (viaCmdExe && typeof folder === 'string' && CMD_EXE_NETWORK_FOLDER_RE.test(folder)) throw new Error(CODEX_NETWORK_FOLDER_REFUSAL)
}

/** Set a variable main owns, removing every other spelling of it first: on
 *  Windows names are case-insensitive and a child reads the FIRST match in
 *  its environment block, so an inherited `conductor_mcp_token` would
 *  otherwise shadow the value set here. */
function setOwned(env: Record<string, string>, name: string, value: string, win32: boolean): void {
  if (win32) for (const k of Object.keys(env)) if (k !== name && k.toUpperCase() === name.toUpperCase()) delete env[k]
  env[name] = value
}

/** Remove a variable: every spelling of it on Windows (names are
 *  case-insensitive there), the one exact name elsewhere. */
function dropVariable(env: Record<string, string>, name: string, win32: boolean): void {
  for (const k of Object.keys(env)) if (win32 ? k.toUpperCase() === name.toUpperCase() : k === name) delete env[k]
}

/** The variables that name a repository for git, whatever folder it starts
 *  in. */
const GIT_REPOSITORY_VARS: readonly string[] = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR']

/** WP2 PR 4, P4.3: the most an Ask launch's `project_doc_max_bytes` may be
 *  (the help folder's AGENTS.md is the user guide and a preamble, far below). */
export const ASK_PROJECT_DOC_MAX_BYTES_CEILING = 16 * 1024 * 1024

/** Where git stops for an Ask launch: the help folder's parent, so git
 *  looks for a repository in the help folder itself and in no folder above
 *  it, wherever the resources folder sits. GIT_CEILING_DIRECTORIES is a list
 *  (`;` on Windows, `:` elsewhere), so a parent whose path holds that
 *  separator or a control character, or a help folder that is not an
 *  absolute path, cannot be bounded and refuses the launch, saying what to
 *  change. The parent is the resources folder (the help folder is its
 *  `help`, help-workspace.ts). */
export function askGitCeiling(helpFolder: string | undefined, win32: boolean): string {
  if (typeof helpFolder !== 'string' || !(win32 ? windowsPathFolderIsFullyQualified(helpFolder) : helpFolder.startsWith('/'))) {
    throw new Error('Cannot start Ask Conductor on Codex: its help folder is not an absolute path.')
  }
  const parent = (win32 ? path.win32 : path.posix).dirname(helpFolder)
  const separator = win32 ? ';' : ':'
  if (parent.includes(separator)) {
    throw new Error(`Cannot start Ask Conductor on Codex: the resources folder's path holds a '${separator}', which git reads as a list of folders: choose a resources folder whose path has none.`)
  }
  if (hasControl(parent)) {
    throw new Error('Cannot start Ask Conductor on Codex: the resources folder\'s path holds a control character: choose a resources folder whose path has none.')
  }
  return parent
}

/** The Ask question's bound (askConductor.ts MAX_QUESTION, the pty:spawn
 *  schema's askPrompt). */
const ASK_QUESTION_MAX = 8_000

/** WP2 PR 4, P4.3: whether an Ask question may ride argv. Argv keeps every
 *  character (PB4); a control character never rides it (the renderer's
 *  normaliseQuestion removes them; one that reaches main is typed through the
 *  run screen instead, whose rule refuses it visibly). Nor does a lone surrogate
 *  (half of an emoji's pair, review RASK-3): argv on Windows would hand Codex
 *  text that is not Unicode, which it refuses as an argument; through the run
 *  screen it is removed with the characters the prompt drops, and the dock told. */
const LONE_SURROGATE_RE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
function askQuestionForArgv(q: unknown): q is string {
  return typeof q === 'string' && q.trim().length > 0 && q.length <= ASK_QUESTION_MAX && !/[\u0000-\u001f\u007f-\u009f]/.test(q) && !LONE_SURROGATE_RE.test(q)
}

/** The Windows command line node-pty builds from a file and its arguments
 *  (its lib/windowsPtyAgent.js argsToCommandLine, node-pty 1.2.0-beta.15):
 *  an argument holding a space or a tab is quoted unless it already starts
 *  AND ends with a double quote, and every double quote is escaped. Mirrored
 *  here so a launch can check what the process will read; the tests pin it to
 *  node-pty's own function. */
export function nodePtyWindowsCommandLine(file: string, args: readonly string[]): string {
  return [file, ...args].map((arg) => {
    const opens = arg[0] === '"'
    const closes = arg[arg.length - 1] === '"'
    const quote = arg === '' || ((arg.includes(' ') || arg.includes('\t')) && arg.length > 1 && !(opens && closes))
    let out = quote ? '"' : ''
    let backslashes = 0
    for (const c of arg) {
      if (c === '\\') { backslashes++; continue }
      out += c === '"' ? '\\'.repeat(backslashes * 2 + 1) + '"' : '\\'.repeat(backslashes) + c
      backslashes = 0
    }
    return out + (quote ? '\\'.repeat(backslashes * 2) + '"' : '\\'.repeat(backslashes))
  }).join(' ')
}

/** A Windows command line split into arguments as a Microsoft C or Rust
 *  program splits it (the CommandLineToArgvW rules): the program name up to
 *  its closing quote or the first space or tab; after it, 2n backslashes and
 *  a quote are n backslashes and a quote that opens or closes, 2n+1 and a
 *  quote are n backslashes and a literal quote, other backslashes are
 *  literal. Two quotes inside a quoted part, which the parsers in use read
 *  differently, give null: the line cannot be vouched for. */
export function splitWindowsCommandLine(line: string): string[] | null {
  const out: string[] = []
  const blank = (c: string | undefined): boolean => c === ' ' || c === '\t'
  let i = 0
  let name = ''
  if (line[0] === '"') {
    const end = line.indexOf('"', 1)
    name = end < 0 ? line.slice(1) : line.slice(1, end)
    i = end < 0 ? line.length : end + 1
  } else {
    while (i < line.length && !blank(line[i])) name += line[i++]
  }
  out.push(name)
  let cur = ''
  let started = false
  let quoted = false
  while (i < line.length) {
    const c = line[i]
    if (blank(c) && !quoted) {
      if (started) out.push(cur)
      cur = ''
      started = false
      i++
      continue
    }
    started = true
    if (c === '\\') {
      let n = 0
      while (line[i] === '\\') { n++; i++ }
      if (line[i] === '"') {
        cur += '\\'.repeat(Math.floor(n / 2))
        if (n % 2 === 1) { cur += '"'; i++ }
      } else {
        cur += '\\'.repeat(n)
      }
      continue
    }
    if (c === '"') {
      if (quoted && line[i + 1] === '"') return null
      quoted = !quoted
      i++
      continue
    }
    cur += c
    i++
  }
  if (started) out.push(cur)
  return out
}

/** Whether node-pty's Windows command line for `file` and `args` splits back
 *  into exactly those arguments. */
export function windowsArgvRoundTrips(file: string, args: readonly string[]): boolean {
  const split = splitWindowsCommandLine(nodePtyWindowsCommandLine(file, args))
  return split !== null && split.length === args.length + 1 && args.every((a, i) => split[i + 1] === a)
}

/** A file Windows runs through cmd.exe: a batch file, its name read as
 *  Windows reads it (trailing dots and spaces dropped). */
const WIN_BATCH_NAME_RE = /\.(bat|cmd)[. ]*$/i

/** ADR-009 round 1 (PR 4): whether the question survives the launch as ONE
 *  argument. Elsewhere node-pty hands the process its arguments as they are;
 *  on Windows it joins them into one command line that codex.exe splits again,
 *  so there the question rides argv only when it holds no double quote, the
 *  executable is started directly (never a batch file, which Windows hands to
 *  cmd.exe to read the line again), and the line splits back into exactly
 *  these arguments. A question that does not is typed through the run screen
 *  instead, as one holding a control character is. */
function askArgvSurvives(executable: string, args: readonly string[], win32: boolean): boolean {
  if (!win32) return true
  const question = args[args.length - 1]
  if (typeof question !== 'string' || question.includes('"')) return false
  if (WIN_BATCH_NAME_RE.test(executable)) return false
  return windowsArgvRoundTrips(executable, args)
}

/** Codex's own part of a launch (SpawnOptions.harnessPart): the fields only it
 *  reads. The first comes from the window's request (checked in
 *  CODEX_WINDOW_PART); the rest are the app's own, built by main for one launch
 *  and never accepted from the window. */
export interface CodexSpawnPart {
  codexOptions?: CodexOptions
  /** Codex (WP2, plan A10): the session's prepared launch in its account's
   *  realm -- the executable setup proved, the realm's environment (ambient
   *  credentials removed, CODEX_HOME set) and its transcript folder. A Codex
   *  spawn runs only from this. Set by main; never from the renderer. */
  realmLaunch?: { executable: string; env: Record<string, string>; sessionsDir: string }
  /** Codex (P3.5): the conversation to resume exactly -- the persisted
   *  target of a restored tab, or the tab's kept conversation on a Restart.
   *  The builder resumes it only when its rollout is in `realmLaunch`'s own
   *  sessions folder, and checks the id again before it reaches argv. Set by
   *  main only: the window's request has a `resume` of the same name (a restored
   *  tab's target), which the shared request schema holds to a UUID; this one is
   *  what main worked out from it (and from the kept conversation) for this
   *  launch, so the part's own `resume` is never read from the request. */
  resume?: { uuid: string; cwd: string }
  /** Codex (P3.10): the session's hook file (its gateway port and token),
   *  when the Hooks gateway is on and listening. The builder gives the launch
   *  the app's hooks only with it, and only when their command can be given
   *  safely (`hooksInstalled`). Set by main only. */
  codexHooks?: { hookFile: string }
  /** Codex (P3.10 round 1, V2): the conversations other open tabs of this
   *  app are on (ids), for the resume picker to say one is open in another
   *  tab. Set by main only. */
  codexOpenElsewhere?: string[]
  /** Codex (WP2 PR 4, P4.3): this launch is an Ask Conductor session in the
   *  app's help folder; the byte bound of the AGENTS.md written there
   *  (help-workspace.ts askConductorProjectDocMaxBytes). The builder passes
   *  `-c project_doc_max_bytes=<n>` and `-c project_root_markers=[]`, so
   *  Codex reads that file whole and no parent folder's joins it. Set by main
   *  only. */
  askProjectDocMaxBytes?: number
  /** Codex (CXSB, 2.1.3-beta.35): what the launch's Windows sandbox is
   *  chosen from (CodexWindowsSandboxFacts). Set by main only, on every local
   *  launch; `windows` false off Windows. Its `version` is read on every
   *  system: the --no-daemon flag depends on it (2.1.3-beta.42). Absent: the
   *  builder gives no choice (a test's launch; main always sets it). */
  codexSandbox?: {
    readonly windows: boolean
    readonly version?: string | null
    readonly mxc?: { readonly available: boolean; readonly denyRead: boolean } | null
    readonly elevated?: 'complete' | 'incomplete' | 'unreadable'
    readonly savedChoice?: string | null
    readonly elevatedFailed?: boolean
  }
}

/** The check of the one field the window sends (it moved here from the spawn
 *  request's schema, which holds the fields every harness shares). */
const CODEX_WINDOW_PART = z.object({
  codexOptions: z.object({
    // Bounded and charset-limited like the Claude model: it becomes a
    // launch argument. The value list lives in sanitize-restored-spawn-options.ts
    // so the fail-open sanitizer drops exactly what this parse would reject.
    model: z.string().max(CODEX_MODEL_MAX).regex(CODEX_MODEL_RE).optional().or(z.literal('')),
    // An allowlist, never a free string: it becomes `-c model_reasoning_effort=<value>`.
    // The list lives with the sanitizer, which drops exactly what this rejects (P3.8).
    reasoningEffort: z.enum(CODEX_EFFORTS).optional(),
    // P3.8 (L2; round 2, PM1): 'plan' launches read-only, as 'read-only' does,
    // then main types Codex's own /plan into its first ready prompt
    // (session-input/first-command.ts).
    permissionsPreset: z.enum(CODEX_PRESETS),
    // 2.1.3-beta.42 (#852): the one choice the window may ask for on a resumed
    // conversation (CodexOptions.resumePermissions); never a wider one.
    resumePermissions: z.literal('standard').optional(),
    // P3.11 (row 62): the extraArgs field for Codex -- the same cap and
    // charset, plus Codex's own refusals (the flags the app sets, the account,
    // provider and endpoint settings, and a word Codex reads as a command);
    // one rule (src/shared/extra-args.ts) for the dialog, this parse, the
    // sanitizer (which drops exactly what this rejects, on every spawn) and the
    // launch builder. Each word becomes one argument.
    extraArgs: z.string().max(EXTRA_ARGS_MAX).regex(EXTRA_ARGS_CHARSET_RE).superRefine((v, ctx) => {
      const problem = codexExtraArgsProblem(v)
      if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `the Codex extra CLI arguments are refused: ${problem}` })
    }).optional(),
  }).optional(),
})

/** What Codex's launch part is (SessionProvider.spawnPart). A Codex launch is
 *  refused without its codexOptions. */
export const CODEX_SPAWN_PART = defineSpawnPart<CodexSpawnPart>({
  owner: 'Codex',
  window: CODEX_WINDOW_PART,
  mainKeys: ['realmLaunch', 'resume', 'codexHooks', 'codexOpenElsewhere', 'askProjectDocMaxBytes', 'codexSandbox'],
  requires: ['codexOptions'],
})

/** This launch's Codex part. A field that is not Codex's own is refused by
 *  name: the launch is never started on it. */
export function codexPartOf(opts: SpawnOptions): CodexSpawnPart {
  const parsed = CODEX_SPAWN_PART.parse(opts.harnessPart, 'main')
  if (!parsed.ok) throw new Error(`the launch is not Codex's: ${parsed.message}`)
  return parsed.part
}

/** The Codex launch for `opts`, with the line the app's log may hold
 *  (`logLine`): an Ask question carried on argv named only by its length,
 *  never its words (P4.3, as Claude's route keeps the question off its logged
 *  line by environment reference). The PTY manager logs that line, never the
 *  arguments themselves. */
export function buildCodexSpawn(opts: SpawnOptions): ProviderSpawnCommand {
  const part = codexPartOf(opts)
  // CXSB (2.1.3-beta.35): the Windows sandbox main chose from what it read
  // before the launch (part.codexSandbox; session-flags.ts
  // codexWindowsSandboxChoice), chosen once here, given on every route below
  // and answered as `codexWindowsSandbox`, so what the launch records is what
  // it gave.
  const sandboxChoice = codexWindowsSandboxChoice(part.codexSandbox)
  const built = { ...buildCodexSpawnCommand(opts, part, sandboxChoice), codexWindowsSandbox: sandboxChoice }
  const q = opts.askPrompt
  let shown: string[] = built.args
  if (built.askPromptOnArgv) {
    const n = built.args.length
    // Always the last argument, right after `--` (built that way below).
    if (typeof q !== 'string' || n < 2 || built.args[n - 2] !== '--' || built.args[n - 1] !== q) {
      return { ...built, logLine: '(arguments not logged)' }
    }
    shown = [...built.args.slice(0, n - 1), `<question, ${[...q].length} characters>`]
  }
  return { ...built, logLine: built.commandLine ?? shown.join(' ') }
}

function buildCodexSpawnCommand(opts: SpawnOptions, part: CodexSpawnPart, sandboxChoice: CodexWindowsSandbox | null): ProviderSpawnCommand {
  const co = part.codexOptions
  if (!co) throw new Error('codexOptions required for Codex spawn')

  // WP2 (plan A10): a Codex session runs only from its prepared launch in its
  // account's realm -- the executable setup proved (never a second lookup)
  // and the realm's environment (ambient credentials removed, CODEX_HOME set).
  const launch = part.realmLaunch
  if (!launch) {
    throw new Error('A Codex session needs its account: choose a Codex account for this session.')
  }
  const executable = launch.executable
  const win32 = process.platform === 'win32'

  // Build the canonical Codex flag list once; both the picker and the direct
  // spawn paths forward the same flags. 2.1.3-beta.25: its leading flags and
  // the conductor server's tail are session-flags.ts's, which the launch on
  // another machine gives from the same code (remote-launch.ts).
  // CXSB (2.1.3-beta.35): with the Windows sandbox chosen for the launch
  // (buildCodexSpawn), on every route below, so Codex's own sandbox menu and
  // the administrator setup it starts never come up by themselves in an app
  // tab.
  const flags: string[] = codexLeadingFlags(co, { choice: sandboxChoice })
  // WP2 PR 4, P4.3 (row 53): an Ask Conductor session reads the app's own
  // AGENTS.md in the app's help folder whole (on Windows it carries the user
  // guide inline) and no parent folder's beside it, as the `analysis`
  // operation scopes its own (cli-runner.ts): the file's byte bound
  // (help-workspace.ts askConductorProjectDocMaxBytes) and no root markers.
  // Plain words, so both routes take them. They override what the user may
  // have set, for the Ask session only, and change no file.
  if (part.askProjectDocMaxBytes !== undefined) {
    const n = part.askProjectDocMaxBytes
    if (!Number.isSafeInteger(n) || n <= 0 || n > ASK_PROJECT_DOC_MAX_BYTES_CEILING) {
      throw new Error('Cannot start Ask Conductor on Codex: the size of its instruction file is not a byte count.')
    }
    flags.push('-c', `project_doc_max_bytes=${n}`, '-c', 'project_root_markers=[]')
  }

  // U6: deliver the conductor MCP config PER-SPAWN via `-c` overrides -- nothing
  // is written to the user's global ~/.codex/config.toml, so plain `codex` outside
  // CCC never tries the dead endpoint. The token rides a bearer header via the
  // CONDUCTOR_MCP_TOKEN env var (Codex sends `Authorization: Bearer <value>`, which
  // the conductor server accepts), so the URL carries only the session id -- no
  // `&`, which keeps it intact through the cmd.exe .cmd-shim spawn path. The
  // token is issued as a Codex one, which keeps codex_review hidden from Codex
  // (no self-review).
  // Built-in tools master (onboarding p6 / Settings): off = no conductor MCP
  // flags at all, so Codex launches without the built-in tools. Read fresh
  // per spawn, the one checked way every reader reads them
  // (conductor-tools-switch.ts): settings that are there but cannot be read
  // keep the built-in tools off until they can. Port 0 (server unbound)
  // behaves identically.
  const tools = readConductorToolSwitches()
  const conductorOn = tools.master
  const mcpPort = conductorOn ? getConductorMcpPort() : 0
  // #876: how that Codex is started (codex-start.ts): an npm or pnpm codex.cmd
  // as node with the package's own entry. Only another batch file goes through
  // cmd.exe. The hook command still goes by what was found (`launcher`), so it
  // stays the one the user has already reviewed.
  const start = codexStartOf(executable, launch.env, () => resolveNodeExe({ env: launch.env, platform: process.platform }))
  const launcher = win32 && /\.(cmd|bat)$/i.test(executable)
  const viaCmdExe = win32 && /\.(cmd|bat)$/i.test(start.file)
  if (mcpPort > 0) {
    // cccSessionId is the ONLY query param, so the URL stays free of `&` — a
    // second param would be a cmd.exe command separator on the win32 .cmd-shim
    // spawn path. The /mcp route is Codex-only and serves the Codex tool set,
    // so no provider marker need ride the URL. The per-session
    // HMAC token (below, via the bearer header) commits to this session id, so
    // the gate verifies the binding the same way a Claude session's is
    // (GHSA-q83v-phcc-hgv4); Codex's tools are install-global, but the token
    // still cannot claim another session's id.
    flags.push(...codexLoopbackToolEntries(mcpPort, opts.sessionId))
    // The tool timeout, then the tools every permissions choice runs without
    // asking (codexConductorToolFlags says why each).
    flags.push(...codexConductorToolFlags())
    // The canvas and browser skills are not on this line: they are in the
    // account's own skills folder (section 10 question 5, answered C;
    // src/main/canvas/codex-guidance.ts), which Codex lists on every route.
  }

  // CLAUDE_MULTI_SESSION_ID identifies the spawning CCC session for downstream
  // hook / telemetry correlation in P3+. Codex CLI itself does not read it; it
  // is transparent pass-through and survives any future env-var hygiene pass.
  // Built on the REALM's environment; nothing set below names a realm or a
  // credential, so CODEX_HOME stays the one the launch set.
  const env: Record<string, string> = { ...launch.env }
  for (const [name, value] of Object.entries(start.env)) setOwned(env, name, value, win32)
  setOwned(env, 'CLAUDE_MULTI_SESSION_ID', opts.sessionId, win32)
  // 2.1.3-beta.18 (ADR-030 S12): the hook mode's variables come only from the
  // session helper, on the launch a holder runs for this session (its
  // manager's hookRoute). One this process inherited (the app started from a
  // held session's own shell) would send this session's hook events to that
  // other session's holder: the forwarder runs the hook mode it names.
  for (const name of Object.values(HOOK_MODE_ENV)) dropVariable(env, name, win32)
  // U6: bearer token for the per-spawn conductor MCP entry above. Per-session
  // HMAC, matched to the cccSessionId baked into the URL (GHSA-q83v-phcc-hgv4).
  if (mcpPort > 0) {
    setOwned(env, 'CONDUCTOR_MCP_TOKEN', issueMcpSessionToken(opts.sessionId, 'codex'), win32)
  }
  // The host's light/dark scheme, the same way the local Claude spawn gets it
  // (book item 34: Codex sessions never did, so a light-mode Codex TUI came up
  // dark). Harmless to a TUI that does not read it.
  if (opts.hostColorScheme) {
    setOwned(env, 'COLORFGBG', colorFgBgValue(opts.hostColorScheme), win32)
  }
  // The working directory stays the PROJECT (a departure from the design's
  // "shim folder as cwd": Codex's workspace IS its cwd, so any other folder
  // would point it at the wrong files). What that protects against -- a
  // program name resolved from the project folder -- is closed instead by
  // NoDefaultCurrentDirectoryInExePath=1, so cmd.exe resolves a program name
  // from PATH.
  if (win32) setOwned(env, 'NoDefaultCurrentDirectoryInExePath', '1', win32)

  // P3.10 (rows 43, 46, 47, 63): the app's hooks, as a Claude session gets
  // its http hooks through its settings file: the same command for every
  // session (Codex asks the user to review a hook once, and keeps the trust
  // while it is unchanged), the session named by the environment the hook
  // inherits (its id above, and the file holding the gateway's port and
  // token). None when the Hooks gateway is off or not listening (no hook
  // file), the forwarder is not deployed yet, or its path cannot be given
  // safely on this launch's route (codexHookCommand).
  // P3.10 round 1 (V3): a launch through the npm .cmd shim can carry the
  // command only as a plain word; when the resources folder's path is not
  // one (the default has a space), it runs the app's plain-path copy of the
  // wrapper under the user's local app data folder, checked again here
  // before it is used (hooks.ts verifyPlainCodexHookWrapper).
  let hooksInstalled = false
  const hookFile = part.codexHooks?.hookFile
  if (typeof hookFile === 'string' && hookFile && path.isAbsolute(hookFile) && !hasControl(hookFile)) {
    let resDir: string | null = null
    try { resDir = getResourcesDirectory() || null } catch { resDir = null }
    const scriptsDir = resDir ? path.join(resDir, 'scripts') : null
    let command = scriptsDir ? codexHookCommand(scriptsDir, process.platform, launcher) : null
    let target = scriptsDir ? path.join(scriptsDir, win32 ? CODEX_HOOK_WRAPPER : CODEX_HOOK_SCRIPT) : null
    if (!command && launcher && resDir && scriptsDir) {
      const plainDir = codexPlainWrapperDir(codexLocalAppData(), resDir)
      if (plainDir && verifyPlainCodexHookWrapper(scriptsDir, plainDir)) {
        command = codexHookCommand(plainDir, 'win32', true)
        target = path.join(plainDir, CODEX_HOOK_WRAPPER)
      }
    }
    // What a hook event runs: the target, and on Windows also the forwarder
    // the wrapper starts from its own folder. Each must be a plain file with
    // one name that only this user can change (isPlainScriptFile). Anything
    // else there (a directory, a link
    // or a hard link, whatever left it there, a deploy that failed included)
    // is refused with a warning naming the file, and the launch starts
    // without hooks, as when the forwarder is not deployed; nothing there at
    // all is that not-deployed case, said by the launch's hooks-off log line.
    let deployed = false
    if (target) {
      const runs = win32 ? [target, path.join(path.dirname(target), CODEX_HOOK_SCRIPT)] : [target]
      const present = (p: string): boolean => {
        try { fs.lstatSync(p); return true } catch { return false }
      }
      const refused = runs.find((p) => present(p) && !isPlainScriptFile(p))
      if (refused) logWarn(`[codex-spawn] ${path.basename(refused)} for the app's hooks is not a plain file with one name that only this user can change; this launch starts without hooks`)
      deployed = !refused && runs.every((p) => isPlainScriptFile(p))
      // And only from the scripts folder made this user's alone in this run:
      // the forwarder and its wrapper run from there, or (the npm shim route)
      // their plain-path copies, which are judged against its bytes.
      const folder = deployed && command && scriptsDir ? scriptFolderRefusal(scriptsDir) : null
      if (folder) {
        logWarn(`[codex-spawn] the scripts folder in the resources folder ${folder}; this launch starts without hooks`)
        deployed = false
      }
      // Nor when this run's deploy of the forwarder, or on Windows of its
      // wrapper, failed (deployFailedThisRun): what is in the scripts folder
      // then is not known to be the app's copy.
      const stale = deployed && command && scriptsDir
        ? (win32 ? [CODEX_HOOK_WRAPPER, CODEX_HOOK_SCRIPT] : [CODEX_HOOK_SCRIPT]).find((n) => deployFailedThisRun(path.join(scriptsDir, n)))
        : undefined
      if (stale) {
        logWarn(`[codex-spawn] ${stale} for the app's hooks could not be brought up to date this run; this launch starts without hooks`)
        deployed = false
      }
    }
    if (command && deployed) {
      flags.push(...codexHookConfigArgs(command))
      setOwned(env, CODEX_HOOK_FILE_ENV, hookFile, win32)
      hooksInstalled = true
    }
  }

  // P3.5 (rows 34, 35): an exact resume, as Claude's `claude --resume <uuid>`
  // (resolveResumeLaunch): the conversation's rollout must be in THIS realm's
  // sessions folder, and the CLI starts in the directory the conversation ran
  // in when that still holds (resolveCodexResume). It bypasses the picker, as
  // Claude's exact resume does. A miss falls back to the picker or a fresh
  // start, never to another account's conversation.
  const resumed = part.resume ? resolveCodexResume(part.resume, { sessionsDir: launch.sessionsDir, configuredCwd: opts.cwd ?? '', sessionId: opts.sessionId }) : null

  // Section B1F: a session of the app runs Codex embedded; with an app `-c`
  // that already does so, the server's auto-start goes off too, so Codex does
  // not warn about it on the hint row (codexDaemonAutoStartOffArgs). Last of
  // the app's flags, before the user's, on every route below (the picker and a
  // held launch keep it as it is).
  // #852: the words a resumed conversation gets on top (codexResumeRights).
  // They count where they are sure to be on the line, an exact resume; the
  // list adds them only to a pick that takes them.
  const resumeRights = codexResumeRights(co)
  flags.push(...codexDaemonAutoStartOffArgs(resumed ? [...resumeRights, ...flags] : flags, co.extraArgs, part.codexSandbox?.version))

  // P3.11 (row 62): the user's extra CLI arguments, after every flag the app
  // sets (so none of the app's arguments can become the value of one of
  // them), each word one argument, on every route below (the picker forwards
  // them). No shell reads them. pty:spawn drops a value codexExtraArgsProblem
  // refuses before the launch (its restore sanitizer runs on every spawn);
  // checked again here, one that reaches the builder refused ends the launch.
  if (co.extraArgs !== undefined) {
    const problem = codexExtraArgsProblem(co.extraArgs)
    if (problem) throw new Error(`Cannot start Codex: its extra CLI arguments are refused: ${problem}.`)
    flags.push(...codexExtraArgWords(co.extraArgs))
  }

  // Ask's conversation list stays inside its help folder (every route: the
  // CLI, and the picker with the git it runs, inherit this environment):
  // git stops at the parent of the folder the launch starts in (askGitCeiling)
  // -- the help folder, or on an exact resume the conversation's own folder,
  // which an Ask launch holds to the help folder (pty-manager). Git finds a
  // repository only from where it starts: an Ask launch carries none of the
  // variables that name one, in any spelling.
  if (part.askProjectDocMaxBytes !== undefined) {
    for (const name of GIT_REPOSITORY_VARS) dropVariable(env, name, win32)
    setOwned(env, 'GIT_CEILING_DIRECTORIES', askGitCeiling((resumed?.cwd || undefined) ?? opts.cwd, win32), win32)
  }
  if (resumed) {
    // The id goes into argv: only a conversation id ever does, whatever the
    // lookup answered (the spawn schema and the lookup check it first).
    if (!CODEX_CONVERSATION_ID_RE.test(resumed.resumeId)) {
      throw new Error('Cannot resume the Codex conversation: its id is not a conversation id.')
    }
    const args = ['resume', resumed.resumeId, ...resumeRights, ...flags]
    const cwd = resumed.cwd || undefined
    // Where it starts: the conversation's folder, else the configured one.
    refuseCmdExeNetworkFolder(viaCmdExe, cwd ?? opts.cwd)
    const resumeCwdMismatch = resumed.cwdMismatch
    // The rollout chosen here, so the status line claims it without a second walk.
    const resumePath = resumed.path
    if (viaCmdExe) {
      const target = codexCmdExeTarget(executable, args, env)
      return { cmd: target.cmd, args: [], commandLine: target.commandLine, env, resumeId: resumed.resumeId, cwd, resumeCwdMismatch, resumePath, hooksInstalled }
    }
    return { cmd: start.file, args: [...start.args, ...args], env, resumeId: resumed.resumeId, cwd, resumeCwdMismatch, resumePath, hooksInstalled }
  }

  // Picker swap: when useResumePicker is true and the picker script is
  // deployed, run `node <picker> <flags>` instead of `codex <flags>`. The
  // picker forwards the flags to `codex resume <uuid>` on pick or to fresh
  // `codex` on N. When the picker is not yet deployed (first-boot race on
  // slow disks / SMB resourcesDir), fall back to direct codex spawn so the
  // session still launches. Mirrors Claude's pty-manager.ts:890-895 fallback.
  if (opts.useResumePicker) {
    const pickerScript = getCodexResumePickerPath()
    // Bare 'node' fails under node-pty/ConPTY on Windows (no PATH lookup):
    // the full node.exe path, from the folders this session's own PATH
    // names (resolveNodeExe), looked up for the platform this launch is
    // built for. No node to run the list (pickerNodeFor): Codex starts
    // directly, below, as when the picker is not deployed, no pick folder is
    // made, and the log says why.
    const nodeExe = pickerScript ? pickerNodeFor(env, process.platform) : null
    if (pickerScript && !nodeExe) logInfo(`[codex-spawn] ${opts.sessionId}: ${CODEX_RESUME_LIST_SKIPPED_NO_NODE}`)
    if (pickerScript && nodeExe) {
      // The picker starts the same proven executable as this launch would
      // (never its own lookup); through cmd.exe under the same rules, and
      // refused here where it would be. Its
      // line may resume a conversation (`resume <id>` before the flags). The
      // picker itself (node) starts in any folder; where it would start the
      // npm launcher in a network folder, it refuses that with the reason.
      if (viaCmdExe) codexCmdExeTarget(executable, ['resume', '00000000-0000-0000-0000-000000000000', ...resumeRights, ...flags], env)
      const pickerEnv = { ...env }
      // #852: what the picker adds to a conversation it resumes; a new one it
      // starts gets `flags` alone. Never one this app inherited.
      dropVariable(pickerEnv, CODEX_RESUME_WORDS_ENV, win32)
      if (resumeRights.length > 0) setOwned(pickerEnv, CODEX_RESUME_WORDS_ENV, JSON.stringify(resumeRights), win32)
      setOwned(pickerEnv, 'CCC_CODEX_EXECUTABLE', start.file, win32)
      dropVariable(pickerEnv, CODEX_LEAD_ARGS_ENV, win32)
      if (start.args.length > 0) setOwned(pickerEnv, CODEX_LEAD_ARGS_ENV, JSON.stringify(start.args), win32)
      // P3.5 (rows 32, 38): where the picker records each decision it makes,
      // so the status line and the tab follow what the session runs: a file
      // in a folder of its own, made for this launch with an unguessable
      // name (owner-only where the platform keeps modes, so no other user
      // can put a file there first), written by the picker only and read and
      // removed, with its folder, by the watcher; one a run left when it
      // ended without the session's end goes at a start a day later
      // (sweepStaleCodexPickFolders). The folder's identity is
      // recorded as made (fix round 3): the watcher and the picker use it
      // only while it is still that folder, never one put in its place.
      let pickFile: string | undefined
      let pickFolder: PickFolderIdentity | null = null
      try {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), CODEX_PICK_DIR_PREFIX))
        pickFolder = codexFolderIdentity(dir)
        if (pickFolder) pickFile = path.join(dir, CODEX_PICK_FILE_NAME)
        else { try { fs.rmdirSync(dir) } catch { /* left empty */ } }
      } catch {
        pickFile = undefined
        pickFolder = null
      }
      if (pickFile && pickFolder) {
        setOwned(pickerEnv, 'CCC_CODEX_PICK_FILE', pickFile, win32)
        setOwned(pickerEnv, 'CCC_CODEX_PICK_DIR_ID', pickFolder.id, win32)
      }
      // The app's config folder, so the picker can name each conversation
      // with its tab's name (session-state.json), as Claude's picker does.
      // Read-only, best-effort.
      try { setOwned(pickerEnv, 'CCC_CONFIG_DIR', getConfigDir(), win32) } catch { /* no names */ }
      // P3.10 round 1 (V2): the conversations other open tabs of this app are
      // on (main's own record, ids only), so the picker can say one is open in
      // another tab -- Codex lets one tab at a time write a conversation --
      // rather than that it is no longer available. Codex never gets it.
      const openElsewhere = (part.codexOpenElsewhere ?? []).filter((id) => typeof id === 'string' && CODEX_CONVERSATION_ID_RE.test(id)).slice(0, CODEX_OPEN_ELSEWHERE_MAX)
      if (openElsewhere.length > 0) setOwned(pickerEnv, CODEX_OPEN_ELSEWHERE_ENV, openElsewhere.join(','), win32)
      return { cmd: nodeExe, args: [pickerScript, ...flags], env: pickerEnv, ...(pickFile && pickFolder ? { pickFile, pickFolder } : {}), hooksInstalled }
    }
    // Fallthrough: picker missing, or no node to run it: spawn codex directly.
  }

  if (viaCmdExe) {
    // node-pty / ConPTY cannot directly invoke .cmd shims; route through cmd.exe.
    // P4.3: an Ask question never rides this line (it refuses whitespace and
    // every character cmd.exe interprets); main types it through the run screen.
    // Never in a folder cmd.exe cannot start in (it would start elsewhere).
    refuseCmdExeNetworkFolder(viaCmdExe, opts.cwd)
    const target = codexCmdExeTarget(executable, flags, env)
    return { cmd: target.cmd, args: [], commandLine: target.commandLine, env, hooksInstalled }
  }
  // WP2 PR 4, P4.3 (PB4): on the direct route an Ask question is the launch's
  // prompt, after `--`, so a question that starts with "-" is never read as a
  // flag, and as ONE argument, whole (8,000 characters, an emoji included,
  // arrived intact on both versions). Only on this fresh launch, the form PB4
  // ran: an exact resume or the picker gets it through the run screen instead, and
  // so does a question the Windows command line would not keep as one
  // argument (askArgvSurvives).
  if (askQuestionForArgv(opts.askPrompt)) {
    const args = [...start.args, ...flags, '--', opts.askPrompt]
    if (askArgvSurvives(start.file, args, win32)) return { cmd: start.file, args, env, hooksInstalled, askPromptOnArgv: true }
  }
  return { cmd: start.file, args: [...start.args, ...flags], env, hooksInstalled }
}
